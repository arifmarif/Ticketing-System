import { can, isStaffRole, type AuthUser, type TicketAccess } from "../auth/permissions";
import { isTerminalTicketStatus } from "../domain/types";
import type { DbClient } from "../db/client";

/**
 * Comment visibility levels (design doc §7.2 / §7.3):
 * - `public`: requester-facing comment; readable by the requester (own ticket) and IT staff.
 * - `internal`: IT-only internal note (catatan internal); readable and writable by IT staff only
 *   (design doc §7.2; NFR-002: internal notes never leak to requesters).
 */
export const COMMENT_VISIBILITIES = ["public", "internal"] as const;
export type CommentVisibility = (typeof COMMENT_VISIBILITIES)[number];

/**
 * A comment as produced by `addComment` (design doc §7.3: ID, tiket, penulis, isi, visibilitas
 * public/internal, waktu dibuat, referensi lampiran opsional).
 */
export interface Comment {
  id: string;
  ticketId: string;
  authorId: string;
  body: string;
  visibility: CommentVisibility;
  createdAt: Date;
  attachmentIds: string[];
}

/**
 * Adds a comment (public or internal) to a ticket (design doc §7.2 / §7.3).
 *
 * Task-mandated interface (task brief / implementation plan): `addComment(ticketId, author, visibility, body, attachmentIds)`.
 * The server-side authorization context (`ticket`) and the persistence client (`db`) are supplied
 * by the caller layer as trailing collaborators, so the business parameters stay positional.
 *
 * Flow: validate body -> authorize write for the visibility -> persist -> return the created
 * comment. Internal notes pass the staff-only write check and are only surfaced to staff on
 * read paths (NFR-002); notification fan-out for comments is owned by the notifications task.
 *
 * - A requester may only add public comments, and only on their own tickets.
 * - An internal note may only be written by an active IT staff member.
 * - An empty body is rejected before anything is persisted (NFR-003: no partial/fake success).
 * - Terminal tickets (Selesai / Ditutup / Dibatalkan) accept no further comment writes
 *   (design doc §7.1 / PRD §8.5: write-after-close is rejected; reopen via the recorded staff
 *   transition is the only path back to an active ticket — design §7.1).
 */
export async function addComment(
  ticketId: string,
  author: AuthUser,
  visibility: CommentVisibility,
  body: string,
  attachmentIds: string[],
  db: DbClient,
  ticket?: TicketAccess | null,
): Promise<Comment> {
  const trimmedBody = body.trim();
  if (trimmedBody.length === 0) {
    throw new Error("Isi komentar wajib diisi.");
  }

  if (!(COMMENT_VISIBILITIES as readonly string[]).includes(visibility)) {
    throw new Error("Visibilitas komentar tidak valid.");
  }

  if (!canWriteComment(author, visibility, ticket)) {
    throw new Error("Anda tidak memiliki izin untuk menambahkan komentar pada tiket ini.");
  }

  const now = new Date();
  const comment: Comment = {
    id: `cmt-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    ticketId,
    authorId: author.id,
    body: trimmedBody,
    visibility,
    createdAt: now,
    attachmentIds,
  };

  await db.query(
    `INSERT INTO komentar (ticket_id, author_id, body, visibility, created_at, attachment_ids)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [ticketId, author.id, trimmedBody, visibility, now, JSON.stringify(attachmentIds)],
  );

  return comment;
}

/**
 * Whether a user may read a comment with the given visibility on a ticket
 * (design doc §7.2: Pengguna/pelapor membaca komentar publik; Petugas menulis komentar publik
 * dan catatan internal; design doc §7.3: komentar menyimpan visibilitas public/internal).
 *
 * Internal notes are readable by IT staff (`it_agent` / `admin`) only and never by requesters
 * (NFR-002 / AC-008). Public comments follow the regular ticket read authorization.
 */
export function canReadComment(
  user: AuthUser | null | undefined,
  visibility: CommentVisibility,
  ticket?: TicketAccess | null,
): boolean {
  if (user === null || user === undefined || user.status !== "active") {
    return false;
  }

  if (visibility === "internal") {
    // Internal notes are IT-only and must never be visible to requesters (NFR-002).
    return isStaffRole(user.role);
  }

  // Public comments follow the normal ticket read authorization (own ticket for requesters).
  return can(user, "read", ticket);
}

/**
 * Whether a user may add a comment with the given visibility on a ticket
 * (design doc §7.2: Petugas IT menulis komentar publik dan catatan internal; pengguna
 * membutuhkan informasi/komentar pada tiketnya; NFR-002: internal notes are IT-staff only).
 * Design doc §7.1 / PRD §8.5: terminal tickets (Selesai / Ditutup / Dibatalkan) accept no
 * further comment writes (write-after-close is rejected; reopen reactivates) — fail closed.
 */
export function canWriteComment(
  user: AuthUser | null | undefined,
  visibility: CommentVisibility,
  ticket?: TicketAccess | null,
): boolean {
  if (user === null || user === undefined || user.status !== "active") {
    return false;
  }

  if (visibility === "internal") {
    // Catatan internal hanya boleh ditulis oleh petugas IT (NFR-002 / design §7.2).
    if (!isStaffRole(user.role)) {
      return false;
    }
  }

  if (isStaffRole(user.role)) {
    // Staff may write public comments and internal notes on tickets in their office scope,
    // but terminal tickets (Selesai / Ditutup / Dibatalkan) accept no further comment writes
    // (design doc §7.1 / PRD §8.5 — write-after-close is rejected; reopen via the recorded
    // staff transition is the only path back to an active ticket).
    if (ticket != null && isTerminalTicketStatus(ticket.status)) {
      return false;
    }
    // Staff may write public comments and internal notes on any ticket in scope.
    return true;
  }

  // Requesters may only add public comments on their own tickets that are not terminal
  // (design doc §7.2 / PRD §8.5: the requester may comment on their own still-open ticket;
  // design doc §7.1: terminal tickets are closed/cancelled).
  return (
    visibility === "public" &&
    ticket != null &&
    ticket.requesterId === user.id &&
    !isTerminalTicketStatus(ticket.status)
  );
}
