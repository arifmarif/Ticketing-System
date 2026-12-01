import { canWriteTicket, type AuthUser, type TicketAccess } from "../auth/permissions";
import { type Ticket } from "../domain/types";
import type { TransactionalDbClient } from "../db/client";
import { recordActivity } from "../domain/activity";
import { validateTicketUpdate, type TicketUpdateInput, type ValidationResult } from "./validation";

export interface UpdateTicketInput {
  db: TransactionalDbClient;
  ticket: Ticket;
  actor: AuthUser;
  input: TicketUpdateInput;
  now?: Date;
}

/**
 * A single ticket field change derived from a validated partial update input.
 * `field` uses the domain (camelCase) ticket field name; `column` is the persisted
 * (snake_case) database column written by the UPDATE statement.
 */
interface TicketFieldUpdate {
  field: string;
  column: string;
  value: unknown;
}

/**
 * Updates a ticket's mutable fields and/or assignment (design doc §7.2 / PRD FR-013, FR-016).
 *
 * Flow: validate partial input -> authorize write (staff-only, write-after-close blocked) ->
 * persist provided fields in a single database transaction -> record the before/after activity ->
 * return the updated Ticket. Absent fields are never written; explicit `null` clears nullable
 * fields (e.g. clearing an assignment).
 *
 * The status workflow itself is owned by the transitions endpoint (`validateTransition`); a PATCH
 * never changes the ticket status directly.
 */
export async function updateTicket(input: UpdateTicketInput): Promise<Ticket> {
  const validation: ValidationResult = validateTicketUpdate(input.input);
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors).join(" "));
  }

  const ticketAccess: TicketAccess = {
    requesterId: input.ticket.createdBy,
    assignedAgentId: input.ticket.penanggungJawab,
    status: input.ticket.status,
  };
  if (!canWriteTicket(input.actor, ticketAccess)) {
    throw new Error("Anda tidak memiliki izin untuk mengupdate tiket.");
  }

  const now = input.now ?? new Date();

  const updates: TicketFieldUpdate[] = [];
  if (input.input.title !== undefined) {
    updates.push({ field: "judul", column: "judul", value: (input.input.title ?? "").trim() });
  }
  if (input.input.description !== undefined) {
    updates.push({ field: "deskripsi", column: "deskripsi", value: (input.input.description ?? "").trim() });
  }
  if (input.input.category !== undefined) {
    updates.push({ field: "kategori", column: "kategori", value: input.input.category.trim() });
  }
  if (input.input.impact !== undefined) {
    updates.push({ field: "dampak", column: "dampak", value: nullableText(input.input.impact) });
  }
  if (input.input.urgency !== undefined) {
    updates.push({ field: "urgensiAwal", column: "urgensi_awal", value: input.input.urgency });
  }
  if (input.input.priority !== undefined) {
    updates.push({ field: "prioritas", column: "prioritas", value: (input.input.priority ?? "").trim() });
  }
  if (input.input.location !== undefined) {
    updates.push({ field: "lokasi", column: "lokasi", value: nullableText(input.input.location) });
  }
  if (input.input.tenggat !== undefined) {
    updates.push({ field: "tenggat", column: "tenggat", value: input.input.tenggat === null ? null : new Date(input.input.tenggat) });
  }
  if (input.input.assignee !== undefined) {
    updates.push({ field: "penanggungJawab", column: "penanggung_jawab", value: nullableText(input.input.assignee) });
  }

  if (updates.length === 0) {
    // Nothing to persist (empty patch): no write, no activity, same ticket returned.
    return input.ticket;
  }

  const after: Ticket = { ...input.ticket, updatedAt: now };
  const before: Record<string, unknown> = {};
  const afterChanges: Record<string, unknown> = {};
  for (const update of updates) {
    before[update.field] = (input.ticket as unknown as Record<string, unknown>)[update.field] ?? null;
    afterChanges[update.field] = update.value;
    if (update.field === "penanggungJawab") {
      after.penanggungJawab = (update.value as string | null) ?? null;
      // FR-013: first_assigned_at stamps the first ever assignment only.
      if ((update.value as string | null) !== null && input.ticket.firstAssignedAt === null) {
        after.firstAssignedAt = now;
      }
    } else {
      (after as unknown as Record<string, unknown>)[update.field] = update.value;
    }
  }

  const setClause = updates.map((update, index) => `${update.column} = $${index + 2}`).join(", ");
  const values: unknown[] = [input.ticket.nomorTiket, ...updates.map((update) => update.value), now];

  await input.db.withTransaction(async (tx) => {
    await tx.query(`UPDATE tiket SET ${setClause}, updated_at = $${values.length} WHERE nomor_tiket = $1`, values);
    await recordActivity({
      db: tx,
      ticketId: input.ticket.nomorTiket,
      actor: input.actor.id,
      type: "updated",
      before,
      after: afterChanges,
      reason: "Pembaruan field tiket oleh petugas IT Support",
    });
  });

  return after;
}

function nullableText(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return text === "" ? null : text;
}
