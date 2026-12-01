import type { DbClient } from "../db/client";
import { searchTickets, type TicketSearchFilters } from "../tickets/search";
import { canReadComment, type Comment, type CommentVisibility } from "../comments/comments";
import { TICKET_STATUSES, type DesignBriefStatus, type Ticket, type TicketStatus } from "../domain/types";
import type { AuthUser, TicketAccess } from "../auth/permissions";

/**
 * REST API read helpers: map persisted `tiket` rows to domain `Ticket` objects
 * and assemble ticket lists through the search + queue-ordering domain modules.
 */

export async function findTicketByNomor(db: DbClient, nomorTiket: string): Promise<Ticket | null> {
  const result = await db.query(`SELECT * FROM tiket WHERE nomor_tiket = $1`, [nomorTiket]);
  const row = result?.rows?.[0];
  return row === undefined ? null : toTicket(row);
}

export async function findTickets(db: DbClient, filters: TicketSearchFilters): Promise<Ticket[]> {
  const result = await db.query(`SELECT * FROM tiket`);
  const tickets = (result?.rows ?? []).map((row) => toTicket(row));
  return searchTickets(filters, tickets);
}

export async function findVisibleComments(
  db: DbClient,
  ticketId: string,
  user: AuthUser,
  access: TicketAccess,
): Promise<Comment[]> {
  const result = await db.query(
    `SELECT id, ticket_id, author_id, body, visibility, created_at, attachment_ids
     FROM komentar
     WHERE ticket_id = $1
     ORDER BY created_at ASC`,
    [ticketId],
  );

  const comments: Comment[] = [];
  for (const row of result?.rows ?? []) {
    const comment = toComment(row as Record<string, unknown>);
    if (canReadComment(user, comment.visibility, access)) {
      comments.push(comment);
    }
  }
  return comments;
}

/**
 * Builds the ticket search filter set from the parsed query string
 * (design doc §7.2 / PRD §13: pencarian dan pemfilteran tiket).
 */
export function ticketFiltersFromQuery(query: Record<string, unknown>): TicketSearchFilters {
  const statusValue = asNullableString(query.status);
  return {
    requesterId: asNullableString(query.requesterId),
    search: asNullableString(query.search),
    category: asNullableString(query.category),
    status:
      statusValue !== null && (TICKET_STATUSES as readonly string[]).includes(statusValue)
        ? (statusValue as TicketStatus)
        : null,
    prioritas: asNullableString(query.prioritas),
    penanggungJawab: asNullableString(query.penanggungJawab),
    lokasi: asNullableString(query.lokasi),
    createdFrom: asDateParam(query.createdFrom),
    createdTo: asDateParam(query.createdTo),
    updatedFrom: asDateParam(query.updatedFrom),
    updatedTo: asDateParam(query.updatedTo),
    tenggatFrom: asDateParam(query.tenggatFrom),
    tenggatTo: asDateParam(query.tenggatTo),
  };
}

function asNullableString(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const text = Array.isArray(value) ? String(value[0] ?? "") : String(value);
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed;
}

function asDateParam(value: unknown): Date | null {
  if (value === undefined || value === null) {
    return null;
  }
  const date = new Date(Array.isArray(value) ? String(value[0] ?? "") : String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toDate(value: unknown): Date {
  if (value instanceof Date) {
    return value;
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function toNullableDate(value: unknown): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toTicket(row: Record<string, unknown>): Ticket {
  const status = String(row.status ?? "Baru") as TicketStatus;
  const designBriefStatus =
    row.design_brief_status === null || row.design_brief_status === undefined
      ? null
      : (row.design_brief_status as DesignBriefStatus);
  const designDraftVersion =
    row.design_draft_version === null || row.design_draft_version === undefined
      ? null
      : Number(row.design_draft_version);

  return {
    nomorTiket: String(row.nomor_tiket ?? ""),
    judul: String(row.judul ?? ""),
    deskripsi: String(row.deskripsi ?? ""),
    kategori: String(row.kategori ?? ""),
    status,
    dampak: row.dampak === null || row.dampak === undefined ? null : String(row.dampak),
    urgensiAwal: String(row.urgensi_awal ?? ""),
    urgensiTriage: row.urgensi_triage === null || row.urgensi_triage === undefined ? null : String(row.urgensi_triage),
    prioritas: String(row.prioritas ?? ""),
    lokasi: row.lokasi === null || row.lokasi === undefined ? null : String(row.lokasi),
    penanggungJawab: row.penanggung_jawab === null || row.penanggung_jawab === undefined ? null : String(row.penanggung_jawab),
    createdBy: String(row.created_by ?? ""),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
    firstAssignedAt: toNullableDate(row.first_assigned_at),
    resolvedAt: toNullableDate(row.resolved_at),
    closedAt: toNullableDate(row.closed_at),
    tenggat: toNullableDate(row.tenggat),
    cancelledReason: row.cancelled_reason === null || row.cancelled_reason === undefined ? null : String(row.cancelled_reason),
    reopenReason: row.reopen_reason === null || row.reopen_reason === undefined ? null : String(row.reopen_reason),
    duplicateOfTicketId:
      row.duplicate_of_ticket_id === null || row.duplicate_of_ticket_id === undefined
        ? null
        : String(row.duplicate_of_ticket_id),
    designOutputType: row.design_output_type === null || row.design_output_type === undefined ? null : String(row.design_output_type),
    designPurpose: row.design_purpose === null || row.design_purpose === undefined ? null : String(row.design_purpose),
    designSizeFormat: row.design_size_format === null || row.design_size_format === undefined ? null : String(row.design_size_format),
    designFinalText: row.design_final_text === null || row.design_final_text === undefined ? null : String(row.design_final_text),
    designMaterials: row.design_materials === null || row.design_materials === undefined ? null : String(row.design_materials),
    designBriefStatus,
    designDraftVersion,
  };
}

function toComment(row: Record<string, unknown>): Comment {
  const visibilityValue = String(row.visibility ?? "public");
  const visibility: CommentVisibility = visibilityValue === "internal" ? "internal" : "public";
  const attachmentIdsRaw = row.attachment_ids;
  let attachmentIds: string[] = [];
  if (typeof attachmentIdsRaw === "string" || Array.isArray(attachmentIdsRaw)) {
    try {
      const parsed = typeof attachmentIdsRaw === "string" ? JSON.parse(attachmentIdsRaw) : attachmentIdsRaw;
      if (Array.isArray(parsed)) {
        attachmentIds = parsed.map((id) => String(id));
      }
    } catch {
      attachmentIds = [];
    }
  }
  return {
    id: String(row.id ?? ""),
    ticketId: String(row.ticket_id ?? ""),
    authorId: String(row.author_id ?? ""),
    body: String(row.body ?? ""),
    visibility,
    createdAt: toDate(row.created_at),
    attachmentIds,
  };
}
