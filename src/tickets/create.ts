import { generateTicketNumber } from "../domain/ticket-number";
import { recordActivity } from "../domain/activity";
import { can, canCreateOnBehalf, type AuthUser } from "../auth/permissions";
import type { DbClient, TransactionalDbClient } from "../db/client";
import { DEFAULT_TICKET_PRIORITY, isDesignCategory, type DesignBriefStatus, type Ticket } from "../domain/types";
import { validateTicketInput } from "./validation";
import type { TicketInput } from "./validation";
import { notify, type NotifyDeps } from "../notifications/notifications";

export interface CreateTicketInput extends TicketInput {
  db: TransactionalDbClient;
  actor: AuthUser;
  /**
   * Requester the ticket is created for (design doc §7.2 / PRD §4.4 WAJIB: Petugas IT
   * "Ya, bila membuat atas nama pelapor"; Administrator: Ya). Required when a staff member
   * creates a ticket on behalf of a requester; requester-created tickets always attribute
   * the ticket to the authenticated actor (server-derived, never client-supplied — AC-005).
   */
  requester?: AuthUser | null;
  /**
   * Notification fan-out collaborators for the post-persistence `ticket_created` dispatch
   * (design doc §11.1/§11.2, PRD §9.1 step 7, FR-012). Optional so the create flow stays
   * unit-testable; when omitted the default email channel (ops inbox, design decision #3) is used.
   */
  notifyDeps?: NotifyDeps;
}

/**
 * Creates a ticket from a validated requester submission (design doc §7.4 / PRD FR-003, FR-005, NFR-003).
 *
 * Flow: validate -> authorize (server-side, NFR-001) -> generate server-side ticket
 * number -> insert ticket row -> record `ticket_created` activity -> return Ticket,
 * all inside a single database transaction (NFR-003: no partial ticket, no false success).
 *
 * After the ticket row and the initial `ticket_created` activity commit successfully, the
 * `ticket_created` notification is dispatched (design doc §11.1/§11.2, PRD §9.1 step 7, FR-012);
 * delivery failures are recorded by `notify` (NFR-005) and never block persistence.
 *
 * Design-category handling (PRD §10.4, AC-022…AC-025):
 * - design submissions must carry the design-required brief fields and a mandatory
 *   design deadline (validated in `validateTicketInput`);
 * - the requested design deadline is stored as pending approval (AC-025): it is never
 *   treated as an approval and never drives priority — the ticket keeps status `Baru`
 *   and the triage default priority ("Belum ditentukan") until triage assigns the final
 *   design priority after approval;
 * - design drafts are created as new versions and never overwrite prior drafts (AC-023);
 * - design revision inputs are persisted on the created design version and the revision
 *   is recorded against that design version (AC-024).
 */
export async function createTicket(input: CreateTicketInput): Promise<Ticket> {
  const validation = validateTicketInput(input);
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors).join(" "));
  }

  if (!can(input.actor, "create")) {
    throw new Error("Anda tidak memiliki izin untuk membuat tiket.");
  }

  // Design doc §7.2 / PRD §4.4 (WAJIB) — Membuat tiket: staff may create a ticket on
  // behalf of a requester ("membuat atas nama pelapor"); requester self-creation keeps the
  // requester identity server-derived from the authenticated actor (never client input — AC-005).
  // Staff cannot impersonate another staff member as the on-behalf requester (see canCreateOnBehalf).
  const requesterIdentity: AuthUser | null =
    input.actor.role === "requester"
      ? input.actor
      : input.requester ?? null;
  if (!canCreateOnBehalf(input.actor, requesterIdentity)) {
    throw new Error("Anda tidak memiliki izin untuk membuat tiket.");
  }
  const requesterId = requesterIdentity ? requesterIdentity.id : input.actor.id;

  const db = input.db;

  const ticket = await db.withTransaction(async (tx) => {
    const nomorTiket = await generateTicketNumber(tx, new Date());
    const title = (input.title ?? "").trim();
    const description = (input.description ?? "").trim();
    const category = input.category ?? "";
    const urgency = input.urgency ?? "";
    const design = isDesignCategory(category);
    const designBriefStatus: DesignBriefStatus | null = design
      ? input.designBriefStatus ?? "Lengkap"
      : null;

    // AC-025: a requested design deadline is not an approval and never auto-prioritizes;
    // design submissions therefore keep the triage default priority ("Belum ditentukan")
    // until triage assigns the final design priority after approval. Requester-supplied
    // design priority is never persisted without design consideration.
    const priority = design
      ? DEFAULT_TICKET_PRIORITY
      : (input.priority ?? DEFAULT_TICKET_PRIORITY);

    // AC-023: a new design draft is a new version and never overwrites a prior draft.
    // AC-024: a design revision is persisted as the next design version and stays linked
    // to the design draft version it revises.
    const designDraftVersion = design
      ? input.designDraftVersion
        ? input.designDraftVersion + 1
        : 1
      : null;
    const designRevisionFrom = design ? (input.designDraftVersion ?? null) : null;

    await tx.query(
      `INSERT INTO tiket (nomor_tiket, judul, deskripsi, kategori, status, dampak, urgensi_awal, urgensi_triage, prioritas, lokasi, penanggung_jawab, created_by, tenggat, design_output_type, design_purpose, design_size_format, design_final_text, design_materials, design_brief_status, design_draft_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
      [
        nomorTiket,
        title,
        description,
        category,
        "Baru",
        input.impact ?? null,
        urgency,
        null,
        priority,
        input.location ?? null,
        input.assignee ?? null,
        requesterId,
        input.tenggat ?? null,
        input.designOutputType ?? null,
        input.designPurpose ?? null,
        input.designSizeFormat ?? null,
        input.designFinalText ?? null,
        input.designMaterials ?? null,
        designBriefStatus,
        designDraftVersion,
      ],
    );

    if (design && designRevisionFrom !== null) {
      // Design revision (AC-024): persist the revision inputs on the created design
      // version and record the revision against that design version.
      await recordActivity({
        db: tx,
        ticketId: nomorTiket,
        actor: input.actor.id,
        type: "design_revision",
        before: { designDraftVersion: designRevisionFrom },
        after: {
          designDraftVersion,
          designOutputType: input.designOutputType ?? null,
          designPurpose: input.designPurpose ?? null,
          designSizeFormat: input.designSizeFormat ?? null,
          designFinalText: input.designFinalText ?? null,
          designMaterials: input.designMaterials ?? null,
          designBriefStatus,
        },
        reason: `Revisi desain dari versi ${designRevisionFrom} menjadi versi ${designDraftVersion}.`,
      });
    } else {
      await recordActivity({
        db: tx,
        ticketId: nomorTiket,
        actor: "sistem",
        type: "ticket_created",
        after: { nomorTiket, status: "Baru" },
      });
    }

    const now = new Date();

    const ticket: Ticket = {
      nomorTiket,
      judul: title,
      deskripsi: description,
      kategori: category,
      status: "Baru",
      dampak: input.impact ?? null,
      urgensiAwal: urgency,
      urgensiTriage: null,
      prioritas: priority,
      lokasi: input.location ?? null,
      penanggungJawab: input.assignee ?? null,
      createdBy: requesterId,
      createdAt: now,
      updatedAt: now,
      firstAssignedAt: null,
      resolvedAt: null,
      closedAt: null,
      tenggat: input.tenggat ?? null,
      cancelledReason: null,
      reopenReason: null,
      duplicateOfTicketId: null,
      designOutputType: input.designOutputType ?? null,
      designPurpose: input.designPurpose ?? null,
      designSizeFormat: input.designSizeFormat ?? null,
      designFinalText: input.designFinalText ?? null,
      designMaterials: input.designMaterials ?? null,
      designBriefStatus,
      designDraftVersion,
    };

    return ticket;
  });

  // Design doc §11.1/§11.2 + PRD §9.1 (main workflow step 7) / FR-012: after the ticket row and
  // the initial activity committed successfully, dispatch the `ticket_created` notification to
  // the IT ops inbox. Runs after successful persistence (NFR-003); `notify` records delivery
  // failures (NFR-005) and never throws, so persistence is never blocked by the email channel.
  // Internal notes are excluded from this event by the notifications module (NFR-002 / AC-008).
  await notify(
    ticket,
    "ticket_created",
    { actorId: requesterId },
    input.notifyDeps,
  );

  return ticket;
}
