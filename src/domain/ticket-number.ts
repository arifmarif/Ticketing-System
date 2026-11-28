import { config } from "../config";
import type { DbClient } from "../db/client";

const TICKET_PREFIX = "IT";
const SEQUENCE_WIDTH = 5;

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
 * Generates the next ticket number for the year of the given date.
 *
 * Task 2 ruling: pure formatter now — sequence starts at 00001 for a new year.
 * The DB-backed sequence / uniqueness-at-creation is owned by Task 4 (ticket creation).
 */
export async function generateTicketNumber(db: DbClient, date: Date): Promise<string> {
  // Pure formatting only; DB sequence logic is intentionally not touched here.
  void db;
  const year = getOfficeYear(date);
  return formatTicketNumber(year, 1);
}
