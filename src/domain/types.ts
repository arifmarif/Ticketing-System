import type { DbClient } from "../db/client";

/**
 * Activity event types written to the Aktivitas table.
 * Minimal initial set for Task 2; full coverage lands in Task 8.
 * `design_revision` links a design submission/revision to its design draft version
 * (design doc §10.4 / AC-022…AC-025).
 */
export type ActivityType =
  | "ticket_created"
  | "status_change"
  | "assignment"
  | "resolution"
  | "cancelled"
  | "design_revision"
  | "updated";

/**
 * Field-level change values (before/after) stored as JSONB.
 * Keys are field names, values the before/after values.
 */
export type ActivityChange = Record<string, unknown>;

/**
 * Input for recording an activity/audit row.
 */
export interface ActivityInput {
  db: DbClient;
  ticketId: string;
  actor: string;
  type: ActivityType;
  before?: ActivityChange;
  after?: ActivityChange;
  reason?: string;
}

/**
 * A persisted activity/audit row.
 */
export interface ActivityRecord {
  id: number;
  ticketId: string;
  actor: string;
  type: ActivityType;
  before: ActivityChange | null;
  after: ActivityChange | null;
  reason: string | null;
  createdAt: Date;
}

/**
 * Active ticket statuses (design doc §7.1).
 */
export const TICKET_STATUSES = [
  "Baru",
  "Dalam triage",
  "Menunggu informasi pengguna",
  "Ditugaskan",
  "Sedang dikerjakan",
  "Menunggu pihak/barang lain",
  "Menunggu konfirmasi pengguna",
  "Selesai",
  "Ditutup",
  "Dibatalkan",
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

/**
 * Terminal ticket statuses (design doc §7.1).
 */
export const TERMINAL_TICKET_STATUSES = [
  "Selesai",
  "Ditutup",
  "Dibatalkan",
] as const;

export type TerminalTicketStatus = (typeof TERMINAL_TICKET_STATUSES)[number];

/**
 * Whether the given ticket status is terminal (design doc §7.1: status terminal is
 * Selesai, Ditutup, and Dibatalkan; reopen is the only path back to an active status).
 */
export function isTerminalTicketStatus(status: string | null | undefined): status is TerminalTicketStatus {
  return status != null && (TERMINAL_TICKET_STATUSES as readonly string[]).includes(status);
}

/**
 * Ticket categories (design doc §7.3 / PRD FR-003, §8.4).
 * Five mandatory categories; requesters may pick "Kendala IT lainnya" when the
 * right category is not known yet.
 */
export const TICKET_CATEGORIES = [
  "Printer",
  "Ganti toner",
  "Jaringan",
  "Desain",
  "Kendala IT lainnya",
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

/**
 * Urgency levels an requester may pick at submission (design doc §7.2/§7.7 PRD):
 * Rendah, Normal, or Mendesak.
 */
export const INITIAL_TICKET_URGENCIES = ["Rendah", "Normal", "Mendesak"] as const;
export type InitialTicketUrgency = (typeof INITIAL_TICKET_URGENCIES)[number];

/**
 * Priority used until triage assigns the final priority (design doc §7.7).
 */
export const DEFAULT_TICKET_PRIORITY = "Belum ditentukan";

/**
 * Design brief status values (design doc §7.4 / PRD §10.4, AC-022): whether the
 * design brief is complete or still awaiting information from the requester.
 */
export const DESIGN_BRIEF_STATUSES = ["Lengkap", "Menunggu informasi"] as const;
export type DesignBriefStatus = (typeof DESIGN_BRIEF_STATUSES)[number];

/**
 * Design category (PRD §8.4 Desain; design doc §7.3 ticket categories).
 */
export const DESIGN_CATEGORY: TicketCategory = "Desain";

/**
 * Placeholder values permitted for design fields before finalization
 * (design doc §7.4 / PRD §8.4 Desain).
 */
export const DESIGN_SIZE_FORMAT_UNKNOWN = "Belum ditentukan";
export const DESIGN_FINAL_TEXT_UNKNOWN = "Belum final";

/**
 * Whether a ticket category is the design category (brief/design workflow).
 */
export function isDesignCategory(category: string | null | undefined): category is TicketCategory {
  return category === DESIGN_CATEGORY;
}

/**
 * A persisted ticket (design doc §7.3: Tiket). Status enums are owned here (Task 2).
 */
export interface Ticket {
  nomorTiket: string;
  judul: string;
  deskripsi: string;
  kategori: string;
  status: TicketStatus;
  dampak: string | null;
  urgensiAwal: string;
  urgensiTriage: string | null;
  prioritas: string;
  lokasi: string | null;
  penanggungJawab: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  firstAssignedAt: Date | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
  tenggat: Date | null;
  cancelledReason: string | null;
  reopenReason: string | null;
  duplicateOfTicketId: string | null;
  /** Design brief fields (design doc §7.4 / PRD §8.4 Desain); design tickets only. */
  designOutputType: string | null;
  designPurpose: string | null;
  designSizeFormat: string | null;
  designFinalText: string | null;
  designMaterials: string | null;
  /** Design brief completeness flag (design doc §7.4 / PRD §10.4, AC-022); design tickets only. */
  designBriefStatus: DesignBriefStatus | null;
  /** Design draft version (design doc §10.4, AC-023); a new draft never overwrites a prior version. */
  designDraftVersion: number | null;
}
