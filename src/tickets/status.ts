import { can, type AuthUser } from "../auth/permissions";
import { DEFAULT_TICKET_PRIORITY, type Ticket, type TicketStatus } from "../domain/types";

/**
 * Status transitions allowed by the IT support workflow (design doc §7.1 status
 * model and transitions table — binding).
 *
 * - Status aktif: Baru, Dalam triage, Menunggu informasi pengguna, Ditugaskan,
 *   Sedang dikerjakan, Menunggu pihak/barang lain, Menunggu konfirmasi pengguna.
 * - Status terminal: Selesai, Ditutup, Dibatalkan.
 * - A terminal ticket may only become active again through a recorded reopen
 *   (Selesai/Ditutup -> Sedang dikerjakan, design §7.1 / AC-016); cancellation is
 *   only valid from active statuses (design §7.1).
 * - Transitions not listed here are rejected without changing the ticket and the
 *   rejection reason is returned (design §7.1).
 */
export const ALLOWED_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  "Baru": ["Dalam triage", "Dibatalkan"],
  "Dalam triage": [
    "Menunggu informasi pengguna",
    "Ditugaskan",
    "Sedang dikerjakan",
    "Menunggu pihak/barang lain",
    "Dibatalkan",
  ],
  "Menunggu informasi pengguna": ["Dalam triage", "Sedang dikerjakan", "Dibatalkan"],
  "Ditugaskan": [
    "Sedang dikerjakan",
    "Menunggu informasi pengguna",
    "Menunggu pihak/barang lain",
    "Dibatalkan",
  ],
  "Sedang dikerjakan": [
    "Menunggu informasi pengguna",
    "Menunggu pihak/barang lain",
    "Menunggu konfirmasi pengguna",
    "Selesai",
    "Dibatalkan",
  ],
  "Menunggu pihak/barang lain": ["Sedang dikerjakan", "Menunggu informasi pengguna", "Dibatalkan"],
  "Menunggu konfirmasi pengguna": ["Sedang dikerjakan", "Selesai", "Dibatalkan"],
  "Selesai": ["Ditutup", "Sedang dikerjakan"],
  "Ditutup": ["Sedang dikerjakan"],
  "Dibatalkan": [],
};

/**
 * Context required by design-doc-mandated conditions on specific transitions
 * (design doc §7.1 transitions table | Syarat wajib; PRD FR-013/FR-014).
 */
export interface TransitionContext {
  /** Hasil penyelesaian / konfirmasi pengguna (WAJIB untuk → Selesai dan → Ditutup; AC-013). */
  resolutionNote?: string | null;
  /** Alasan pembatalan (WAJIB untuk → Dibatalkan; AC-016). */
  cancelReason?: string | null;
  /** Alasan reopen / alasan kendala masih ada (WAJIB untuk reopen dari Selesai/Ditutup; AC-016). */
  reopenReason?: string | null;
  /** Pertanyaan/tindakan yang diminta kepada pengguna (WAJIB untuk → Menunggu informasi pengguna; AC-014). */
  question?: string | null;
  /** Jawaban atau aktivitas tercatat (WAJIB untuk → Dalam triage dari "Menunggu informasi pengguna"; design §7.1 row 124). */
  answer?: string | null;
  /** Alasan dan tindak lanjut pihak/barang yang ditunggu (WAJIB untuk → Menunggu pihak/barang lain; AC-015). */
  waitingReason?: string | null;
  /** Catatan solusi/hasil tersedia untuk konfirmasi pengguna (WAJIB untuk → Menunggu konfirmasi pengguna). */
  solutionNote?: string | null;
  /** Penanggung jawab aktif yang ditugaskan (FR-013: agent sets penanggung jawab). */
  assignee?: string | null;
  /** Nomor tiket utama bila tiket ini ditandai duplikat (FR-014); dicatat bersama alasan. */
  duplicateOfTicketId?: string | null;
}

/**
 * Outcome of a status transition decision (design doc §7.1 / PRD FR-013, FR-014).
 */
export interface TransitionResult {
  allowed: boolean;
  from: TicketStatus;
  to: TicketStatus;
  reason: string | null;
}

/**
 * Whether the transition from `from` to `to` is a reopen (design doc §7.1 / AC-016):
 * a terminal ticket (Selesai / Ditutup) reactivated through the recorded staff reopen flow.
 */
export function isReopenTransition(from: TicketStatus, to: TicketStatus): boolean {
  return (from === "Selesai" || from === "Ditutup") && to === "Sedang dikerjakan";
}

function hasText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Whether an active handler (penanggung jawab) is assigned (FR-013).
 */
function hasAssignee(ticket: Ticket, context: TransitionContext): boolean {
  const assignee = context.assignee ?? ticket.penanggungJawab ?? null;
  return hasText(assignee);
}

/**
 * Whether triage concluded with the mandatory outcome fields set (FR-013:
 * agent sets dampak, urgensi hasil triage, prioritas final, penanggung jawab).
 */
function hasTriageOutcome(ticket: Ticket, context: TransitionContext): boolean {
  const dampak = (ticket.dampak ?? "").trim();
  const urgensiTriage = (ticket.urgensiTriage ?? "").trim();
  const prioritas = (ticket.prioritas ?? "").trim();
  return (
    dampak.length > 0 &&
    urgensiTriage.length > 0 &&
    prioritas.length > 0 &&
    prioritas !== DEFAULT_TICKET_PRIORITY &&
    hasAssignee(ticket, context)
  );
}

/**
 * Validates a ticket status transition against the approved design transition
 * table (design doc §7.1), mandatory transition conditions, and server-side
 * authorization (NFR-001; design doc §7.2 staff-only status transitions).
 *
 * Returns a `TransitionResult`; an unallowed transition never changes the
 * ticket and carries a Bahasa Indonesia rejection reason (NFR-007).
 */
export function validateTransition(
  ticket: Ticket,
  to: TicketStatus,
  actor: AuthUser,
  context: TransitionContext = {},
): TransitionResult {
  const from = ticket.status;

  const reject = (reason: string): TransitionResult => ({
    allowed: false,
    from,
    to,
    reason,
  });

  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    return reject(`Transisi status dari "${from}" ke "${to}" tidak diizinkan.`);
  }

  if (!can(actor, "transition")) {
    return reject("Anda tidak memiliki izin untuk melakukan transisi status.");
  }

  const isReopen = isReopenTransition(from, to);
  if (isReopen && !hasText(context.reopenReason)) {
    return reject("Alasan reopen wajib diisi sebelum tiket dapat dibuka kembali.");
  }

  switch (to) {
    case "Dalam triage":
      // Design §7.1 row 124: dari "Menunggu informasi pengguna", wajib jawaban atau
      // aktivitas tercatat sebelum tiket dapat kembali ke dalam triage.
      if (from === "Menunggu informasi pengguna" && !hasText(context.answer)) {
        return reject("Jawaban atau aktivitas tercatat wajib dicatat sebelum tiket dapat dikembalikan ke dalam triage.");
      }
      break;
    case "Selesai":
      // Hasil dan alasan wajib tanpa konfirmasi (AC-013); konfirmasi pengguna
      // tercatat sebagai catatan solusi/hasil.
      if (!hasText(context.resolutionNote)) {
        return reject("Catatan hasil penyelesaian wajib diisi sebelum status dapat diselesaikan.");
      }
      break;
    case "Ditutup":
      // Hasil penyelesaian tersedia (design §7.1: Selesai -> Ditutup).
      if (!hasText(context.resolutionNote)) {
        return reject("Hasil penyelesaian wajib tersedia sebelum tiket dapat ditutup.");
      }
      break;
    case "Dibatalkan": {
      if (!hasText(context.cancelReason)) {
        return reject("Alasan pembatalan wajib diisi sebelum tiket dapat dibatalkan.");
      }
      // FR-014: menandai tiket duplikat (dengan tautan nomor tiket utama) wajib
      // mencatat nomor tiket utama bila tiket ini ditandai duplikat.
      const duplicateOfTicketId = context.duplicateOfTicketId ?? ticket.duplicateOfTicketId;
      if (context.duplicateOfTicketId != null && !hasText(duplicateOfTicketId)) {
        return reject("Nomor tiket utama bila tiket ini ditandai duplikat wajib dicatat sebelum tiket dapat dibatalkan.");
      }
      break;
    }
    case "Menunggu informasi pengguna":
      if (!hasText(context.question)) {
        return reject("Pertanyaan atau tindakan yang diminta wajib dicatat sebelum menunggu informasi pengguna.");
      }
      break;
    case "Menunggu pihak/barang lain":
      if (!hasText(context.waitingReason)) {
        return reject("Alasan dan tindak lanjut wajib dicatat sebelum menunggu pihak/barang lain.");
      }
      break;
    case "Menunggu konfirmasi pengguna":
      if (!hasText(context.solutionNote)) {
        return reject("Catatan solusi/hasil wajib tersedia sebelum menunggu konfirmasi pengguna.");
      }
      break;
    case "Ditugaskan":
      if (!hasTriageOutcome(ticket, context)) {
        return reject(
          "Triage wajib diselesiakan sebelum tiket dapat ditugaskan: dampak, urgensi hasil triage, prioritas final, dan penanggung jawab.",
        );
      }
      break;
    case "Sedang dikerjakan": {
      if (!isReopen) {
        if (!hasAssignee(ticket, context)) {
          return reject("Penanggung jawab petugas wajib ditentukan sebelum tiket dapat dikerjakan.");
        }
        if (from === "Dalam triage" && !hasTriageOutcome(ticket, context)) {
          return reject(
            "Triage wajib diselesiakan sebelum tiket dapat dikerjakan: dampak, urgensi hasil triage, prioritas final, dan penanggung jawab.",
          );
        }
      }
      // Kendala masih ada; alasan tercatat (design §7.1: Menunggu konfirmasi pengguna -> Sedang dikerjakan).
      if (from === "Menunggu konfirmasi pengguna" && !hasText(context.reopenReason)) {
        return reject("Alasan kendala masih ada wajib dicatat sebelum tiket dipindah ke penanganan.");
      }
      break;
    }
    default:
      // Design §7.1: transisi yang tidak tercantum harus ditolak tanpa mengubah tiket.
      return reject(`Transisi status dari "${from}" ke "${to}" tidak diizinkan.`);
  }

  return { allowed: true, from, to, reason: null };
}
