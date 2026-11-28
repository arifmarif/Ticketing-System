import {
  INITIAL_TICKET_URGENCIES,
  TICKET_CATEGORIES,
} from "../domain/types";
import type {
  InitialTicketUrgency,
  TicketCategory,
} from "../domain/types";

export const TITLE_MIN_LENGTH = 5;
export const TITLE_MAX_LENGTH = 120;
export const DESCRIPTION_MIN_LENGTH = 10;

/**
 * Requester-facing ticket submission fields. All fields are optional at the
 * type level because validation decides which are required (design doc §7.4 / PRD FR-003, FR-005).
 */
export interface TicketInput {
  title?: string;
  description?: string;
  category?: string;
  impact?: string | null;
  urgency?: string;
  priority?: string;
  location?: string | null;
  assignee?: string | null;
  tenggat?: Date | null;
}

/**
 * Field-level validation outcome (design doc §7.4 / PRD FR-003, FR-005).
 * Error keys are field names; values are Bahasa Indonesia messages (NFR-007).
 */
export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

function isTicketCategory(value: string | undefined): value is TicketCategory {
  return (
    value !== undefined &&
    (TICKET_CATEGORIES as readonly string[]).includes(value)
  );
}

function isInitialUrgency(value: string | undefined): value is InitialTicketUrgency {
  return (
    value !== undefined &&
    (INITIAL_TICKET_URGENCIES as readonly string[]).includes(value)
  );
}

/**
 * Validates a ticket submission (design doc §7.4 / PRD FR-003, FR-005, FR-005):
 * - kategori wajib (WAJIB; one of the five design categories);
 * - judul wajib after trim: 5-120 chars;
 * - deskripsi wajib after trim: min 10 chars;
 * - urgensi awal wajib (Rendah / Normal / Mendesak).
 */
export function validateTicketInput(input: TicketInput): ValidationResult {
  const errors: Record<string, string> = {};
  const title = (input.title ?? "").trim();
  const description = (input.description ?? "").trim();

  if (title.length < TITLE_MIN_LENGTH || title.length > TITLE_MAX_LENGTH) {
    errors.title = `Judul harus terdiri dari ${TITLE_MIN_LENGTH} sampai ${TITLE_MAX_LENGTH} karakter.`;
  }

  if (description.length < DESCRIPTION_MIN_LENGTH) {
    errors.description = `Deskripsi harus minimal ${DESCRIPTION_MIN_LENGTH} karakter.`;
  }

  if (!input.category || !isTicketCategory(input.category)) {
    errors.category = input.category
      ? "Kategori tidak valid."
      : "Kategori wajib dipilih.";
  }

  if (!input.urgency || !isInitialUrgency(input.urgency)) {
    errors.urgency = "Urgensi awal wajib dipilih.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
