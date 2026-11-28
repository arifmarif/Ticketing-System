import type { DbClient } from "../db/client";

/**
 * Activity event types written to the Aktivitas table.
 * Minimal initial set for Task 2; full coverage lands in Task 8.
 */
export type ActivityType =
  | "ticket_created"
  | "status_change"
  | "assignment"
  | "resolution"
  | "cancelled";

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
