import { config } from "../config";
import type { DbClient } from "../db/client";

const TICKET_PREFIX = "IT";
const SEQUENCE_WIDTH = 5;
const FIRST_SEQUENCE_OF_YEAR = 1;

/**
 * Pure ticket number formatter: IT-YYYY-NNNNN (e.g. IT-2026-00001).
 */
export function formatTicketNumber(year: number, sequence: number): string {
  const paddedYear = year.toString().padStart(4, "0");
  const paddedSequence = sequence.toString().padStart(SEQUENCE_WIDTH, "0");
  return `${TICKET_PREFIX}-${paddedYear}-${paddedSequence}`;
}

/**
 * Year component of the given instant expressed in the office timezone (NFR-008).
 */
function getOfficeYear(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: config.officeTimezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const yearPart = parts.find((part) => part.type === "year");
  const year = Number(yearPart?.value ?? date.getUTCFullYear());
  return Number.isFinite(year) ? year : date.getUTCFullYear();
}

/**
 * Generates the next ticket number for the office year of the given date (FR-004).
 * Sequence continues from the latest ticket issued in that office year;
 * a year without prior tickets starts at sequence 00001.
 */
export async function generateTicketNumber(db: DbClient, date: Date): Promise<string> {
  const year = getOfficeYear(date);
  const lastSequence = await getLastTicketSequence(db, year);
  const sequence = lastSequence + 1;
  return formatTicketNumber(year, sequence);
}

/**
 * Latest ticket sequence issued in the given office year, or the first
 * sequence of the year (00001) when no ticket has been issued yet.
 */
async function getLastTicketSequence(db: DbClient, year: number): Promise<number> {
  const query = typeof db?.query === "function" ? db.query.bind(db) : undefined;
  if (query === undefined) {
    // No ticket history resolvable yet: the next ticket of the year starts at 00001.
    return FIRST_SEQUENCE_OF_YEAR - 1;
  }
  const result = await query(
    `SELECT "id", "nomor_tiket" FROM tiket ORDER BY "id" DESC LIMIT 1`
  );
  const row = result?.rows?.[0];
  if (!row) {
    return FIRST_SEQUENCE_OF_YEAR - 1;
  }
  const parts = String(row.nomor_tiket ?? "").split("-");
  const lastYear = Number(parts[1]);
  const lastSequence = Number(parts[2]);
  if (
    parts[0] !== TICKET_PREFIX ||
    !Number.isFinite(lastYear) ||
    !Number.isFinite(lastSequence) ||
    lastYear !== year
  ) {
    return FIRST_SEQUENCE_OF_YEAR - 1;
  }
  return lastSequence;
}
