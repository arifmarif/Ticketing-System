import { generateTicketNumber } from "../domain/ticket-number";
import { recordActivity } from "../domain/activity";
import { can } from "../auth/permissions";
import type { AuthUser } from "../auth/permissions";
import type { DbClient } from "../db/client";
import { DEFAULT_TICKET_PRIORITY } from "../domain/types";
import type { Ticket } from "../domain/types";
import { validateTicketInput } from "./validation";
import type { TicketInput } from "./validation";

export interface CreateTicketInput extends TicketInput {
  db: DbClient;
  actor: AuthUser;
}

/**
 * Creates a ticket from a validated requester submission (design doc §7.4 / PRD FR-003, FR-005, NFR-003).
 *
 * Flow: validate -> authorize (server-side, NFR-001) -> generate server-side ticket
 * number -> insert ticket row -> record `ticket_created` activity -> return Ticket.
 * Invalid submissions never reach persistence (no partial ticket, NFR-003).
 */
export async function createTicket(input: CreateTicketInput): Promise<Ticket> {
  const validation = validateTicketInput(input);
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors).join(" "));
  }

  if (!can(input.actor, "create")) {
    throw new Error("Anda tidak memiliki izin untuk membuat tiket.");
  }

  const nomorTiket = await generateTicketNumber(input.db, new Date());
  const title = (input.title ?? "").trim();
  const description = (input.description ?? "").trim();
  const category = input.category ?? "";
  const urgency = input.urgency ?? "";
  const priority = input.priority ?? DEFAULT_TICKET_PRIORITY;

  await input.db.query(
    `INSERT INTO tiket (nomor_tiket, judul, deskripsi, kategori, status, dampak, urgensi_awal, urgensi_triage, prioritas, lokasi, penanggung_jawab, created_by, tenggat)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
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
      input.actor.id,
      input.tenggat ?? null,
    ]
  );

  await recordActivity({
    db: input.db,
    ticketId: nomorTiket,
    actor: "sistem",
    type: "ticket_created",
    after: { nomorTiket, status: "Baru" },
  });

  const now = new Date();

  return {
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
    createdBy: input.actor.id,
    createdAt: now,
    updatedAt: now,
    firstAssignedAt: null,
    resolvedAt: null,
    closedAt: null,
    tenggat: input.tenggat ?? null,
    cancelledReason: null,
    reopenReason: null,
    duplicateOfTicketId: null,
  };
}
