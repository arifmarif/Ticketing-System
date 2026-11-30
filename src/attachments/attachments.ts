import { randomUUID } from "crypto";
import { can, isStaffRole, type AuthUser, type TicketAccess } from "../auth/permissions";
import { isTerminalTicketStatus } from "../domain/types";
import type { DbClient, TransactionalDbClient } from "../db/client";

/**
 * Attachment and file security rules (design doc 7.3 / design decision #4,
 * stakeholder decision 2026-11-28: max 10 MB; tipe allowlist; max 5 lampiran/tiket;
 * privat; tanpa tautan publik permanen).
 */

/** Maximum attachment size in bytes (design decision #4: Max 10 MB). */
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

/** Maximum number of attachments per ticket (design decision #4). */
export const MAX_ATTACHMENTS_PER_TICKET = 5;

/**
 * Allowlist of attachment MIME types accepted for IT support tickets
 * (design decision #4: tipe allowlist). Malware scanning is inactive on v1
 * (design decision #5) and uploads outside this allowlist are rejected.
 */
export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
] as const;

export type AttachmentVisibility = "public" | "internal";

/**
 * A file submitted for upload to a ticket (design doc 7.3: Lampiran: nama asli,
 * tipe media, ukuran, lokasi privat, visibilitas public/internal).
 */
export interface AttachmentFile {
  fileName: string;
  mimeType: string;
  size: number;
}

/**
 * Field-level validation outcome for an upload (design doc 7.4 / PRD NFR-007:
 * error messages are Bahasa Indonesia; NFR-003: no partial/fake success).
 */
export interface UploadValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

/**
 * A stored (or retrieved) private attachment record (design doc 7.3: Lampiran:
 * ID, tiket, pengunggah, nama asli, tipe media, ukuran, lokasi privat, visibilitas
 * public/internal, waktu unggah, status validasi/pemindaian bila tersedia).
 */
export interface Attachment {
  id: string;
  ticketId: string;
  uploadedBy: string;
  originalFileName: string;
  mimeType: string;
  size: number;
  /** Private server-generated storage location; never derived from the user filename. */
  storageKey: string;
  visibility: AttachmentVisibility;
  createdAt: Date;
}

/**
 * Validates an upload against the approved file-security limits (design decision #4,
 * PRD NFR-003: reject clearly, no partial storage; NFR-007: Bahasa Indonesia messages).
 *
 * - Reject files larger than the 10 MB maximum.
 * - Reject MIME types outside the allowlist.
 * - Reject submissions when the ticket already holds the maximum of 5 attachments.
 */
export function validateUpload(
  file: AttachmentFile,
  attachmentsInTicket: number = 0,
): UploadValidationResult {
  const errors: Record<string, string> = {};

  if (file.size > MAX_FILE_SIZE_BYTES) {
    errors.size = `File terlalu besar. Batas ukuran maksimal adalah ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`;
  }

  if (!(ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(file.mimeType)) {
    errors.mimeType = "Jenis file tidak didukung.";
  }

  if (attachmentsInTicket >= MAX_ATTACHMENTS_PER_TICKET) {
    errors.limit = `Maksimal ${MAX_ATTACHMENTS_PER_TICKET} lampiran per tiket.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Whether a user may read an attachment with the given visibility on a ticket
 * (design doc 7.2/7.3: requester uploads/reads attachments on own ticket; IT staff
 * reads any in office scope; internal attachments are staff-only - NFR-002).
 */
export function canReadAttachment(
  user: AuthUser | null | undefined,
  visibility: AttachmentVisibility,
  ticket?: TicketAccess | null,
): boolean {
  if (user === null || user === undefined || user.status !== "active") {
    return false;
  }

  if (visibility === "internal") {
    // Internal attachments are IT-staff only and never leak to requesters (NFR-002).
    return isStaffRole(user.role);
  }

  // Public attachments follow the regular ticket read authorization.
  return can(user, "read", ticket);
}

/**
 * Whether a user may store an attachment with the given visibility on a ticket
 * (design doc 7.2: requester uploads to own still-active ticket; staff manage any
 * in office scope; internal attachments staff-only; design doc §7.1: terminal tickets
 * Selesai/Ditutup/Dibatalkan accept no further writes — write-after-close is rejected).
 */
export function canWriteAttachment(
  user: AuthUser | null | undefined,
  visibility: AttachmentVisibility,
  ticket?: TicketAccess | null,
): boolean {
  if (user === null || user === undefined || user.status !== "active") {
    return false;
  }

  if (visibility === "internal") {
    // Internal attachments are staff-only (NFR-002).
    if (!isStaffRole(user.role)) {
      return false;
    }
  }

  if (isStaffRole(user.role)) {
    // Staff may store attachments on tickets in their office scope, but terminal
    // tickets (Selesai / Ditutup / Dibatalkan) accept no further attachment writes
    // (design doc §7.1 / PRD §8.5 — write-after-close is rejected; reopen reactivates).
    if (ticket != null && isTerminalTicketStatus(ticket.status)) {
      return false;
    }
    // Staff may store public/internal attachments on any ticket in their scope.
    return true;
  }

  // Requesters may only store public attachments on their own tickets that are not
  // terminal (design doc §7.2 / PRD §8.5: uploader may only attach to own ticket that is
  // still open; design doc §7.1: terminal tickets are closed/cancelled).
  return (
    ticket != null &&
    ticket.requesterId === user.id &&
    !isTerminalTicketStatus(ticket.status)
  );
}

/**
 * Stores an already-validated private attachment for a ticket (design doc 7.3:
 * file storage privat; penyimpanan tidak dikendalikan langsung oleh nama file pengguna;
 * tanpa tautan publik permanen).
 *
 * Flow: validate file -> authorize write -> run the per-ticket count check + insert
 * inside a single transaction that locks the ticket row -> persist private storage record ->
 * return the stored attachment (no public link).
 *
 * - Oversized or non-allowlist files are rejected before any persistence (NFR-003: no partial ticket).
 * - Storage key is server-generated and opaque; the user-controlled original file name is
 *   stored as metadata only.
 * - The stored record carries no public permanent link (design decision #4).
 * - Terminal tickets (Selesai / Ditutup / Dibatalkan) reject attachment writes before any
 *   persistence (design doc §7.1 / PRD §8.5: write-after-close is not permitted; reopen via
 *   the recorded staff transition is the only path back to an active ticket).
 * - The per-ticket attachment limit check (COUNT) and the INSERT run inside one transaction
 *   that locks the ticket row first, so concurrent uploads for the same ticket serialize and
 *   the design limit (max 5 lampiran per tiket) cannot be exceeded (task review fix).
 */
export async function storeAttachment(
  ticketId: string,
  file: AttachmentFile,
  actor: AuthUser,
  visibility: AttachmentVisibility,
  db: TransactionalDbClient,
  ticket?: TicketAccess | null,
): Promise<Attachment> {
  const validation = validateUpload(file);
  if (!validation.valid) {
    throw new Error(Object.values(validation.errors).join(" "));
  }

  if (!canWriteAttachment(actor, visibility, ticket)) {
    throw new Error("Anda tidak memiliki izin untuk mengunggah lampiran pada tiket ini.");
  }

  return db.withTransaction(async (tx) => {
    // Serialize concurrent attachment writes on the same ticket (FOR UPDATE) so the
    // per-ticket limit check below is race-free within this transaction.
    await tx.query(`SELECT id FROM tiket WHERE nomor_tiket = $1 FOR UPDATE`, [ticketId]);

    const countResult = await tx.query(
      `SELECT COUNT(*) AS count FROM lampiran WHERE ticket_id = $1`,
      [ticketId],
    );
    const existingCount = Number(
      (countResult.rows[0] as Record<string, unknown> | undefined)?.count ?? 0,
    );

    const countValidation = validateUpload(file, existingCount);
    if (!countValidation.valid) {
      throw new Error(Object.values(countValidation.errors).join(" "));
    }

    const now = new Date();
    const attachment: Attachment = {
      id: `att-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
      ticketId,
      uploadedBy: actor.id,
      originalFileName: file.fileName,
      mimeType: file.mimeType,
      size: file.size,
      storageKey: `att/${randomUUID()}`,
      visibility,
      createdAt: now,
    };

    await tx.query(
      `INSERT INTO lampiran (id, ticket_id, uploaded_by, original_file_name, mime_type, size_bytes, storage_key, visibility, validation_status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        attachment.id,
        ticketId,
        actor.id,
        file.fileName,
        file.mimeType,
        file.size,
        attachment.storageKey,
        visibility,
        "valid",
        now,
      ],
    );

    return attachment;
  });
}

/**
 * Maps a persisted `lampiran` row (snake_case columns) to the domain `Attachment`.
 */
function toAttachment(row: Record<string, unknown>): Attachment {
  const createdAt = row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at));
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    uploadedBy: String(row.uploaded_by),
    originalFileName: String(row.original_file_name),
    mimeType: String(row.mime_type),
    size: Number(row.size_bytes),
    storageKey: String(row.storage_key),
    visibility: row.visibility === "internal" ? "internal" : "public",
    createdAt,
  };
}

/**
 * Retrieves a private attachment for a ticket (design doc 7.3 / NFR-002: internal
 * attachments never leak to requesters; NFR-001: server-side authorization per request).
 *
 * Returns `null` when the actor may not access the ticket or the attachment -
 * never throws for authorization failures and never returns another user's data.
 */
export async function getAttachment(
  ticketId: string,
  attachmentId: string,
  actor: AuthUser,
  db: DbClient,
  ticket?: TicketAccess | null,
): Promise<Attachment | null> {
  // Server-side authorization gate before any attachment data is read (NFR-001).
  if (!can(actor, "read", ticket)) {
    return null;
  }

  const result = await db.query(
    `SELECT id, ticket_id, uploaded_by, original_file_name, mime_type, size_bytes, storage_key, visibility, created_at
     FROM lampiran WHERE ticket_id = $1 AND id = $2`,
    [ticketId, attachmentId],
  );

  const row = result.rows[0];
  if (row === undefined) {
    return null;
  }

  const attachment = toAttachment(row);
  if (attachment.visibility === "internal" && !isStaffRole(actor.role)) {
    // Internal attachments are IT-staff only and must never leak to requesters (NFR-002).
    return null;
  }

  return attachment;
}
