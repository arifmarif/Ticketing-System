import {
  DESIGN_BRIEF_STATUSES,
  DESIGN_FINAL_TEXT_UNKNOWN,
  DESIGN_SIZE_FORMAT_UNKNOWN,
  INITIAL_TICKET_URGENCIES,
  TICKET_CATEGORIES,
  isDesignCategory,
} from "../domain/types";
import type {
  DesignBriefStatus,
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
/**
 * Partial ticket update input accepted by staff update flows (`PATCH /api/tickets/:id`).
 * All fields are optional because the update applies only the fields present in the request
 * (design doc §7.2 / PRD FR-013, FR-016: staff corrections and assignments).
 */
export interface TicketUpdateInput {
  title?: string;
  description?: string;
  category?: string;
  impact?: string | null;
  urgency?: string;
  priority?: string;
  location?: string | null;
  tenggat?: Date | string | null;
  assignee?: string | null;
}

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
  /** Design brief fields (design doc §7.4 / PRD §8.4 Desain). */
  designOutputType?: string | null;
  designPurpose?: string | null;
  designSizeFormat?: string | null;
  designFinalText?: string | null;
  designMaterials?: string | null;
  /** Design brief completeness flag (design doc §7.4 / PRD §10.4, AC-022). */
  designBriefStatus?: DesignBriefStatus | null;
  /**
   * Design draft version this design submission revises (design doc §10.4, AC-023/AC-024).
   * Absent for a first design draft; a design revision references the draft version it
   * revises and creates the next design draft version instead of overwriting it.
   */
  designDraftVersion?: number | null;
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
 * - urgensi awal wajib (Rendah / Normal / Mendesak);
 * - design category (Desain): design-required brief fields (WAJIB per PRD §8.4)
 *   and mandatory design deadline (tenggat wajib) before any ticket is created.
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

  if (isDesignCategory(input.category)) {
    // Design-required brief fields (PRD §8.4 Desain; WAJIB) — design ticket.
    const designOutputType = (input.designOutputType ?? "").trim();
    if (designOutputType.length === 0) {
      errors.designOutputType = "Jenis keluaran desain wajib diisi.";
    }

    const designPurpose = (input.designPurpose ?? "").trim();
    if (designPurpose.length === 0) {
      errors.designPurpose = "Tujuan desain wajib diisi.";
    }

    const designSizeFormat = (input.designSizeFormat ?? "").trim();
    if (designSizeFormat.length === 0) {
      errors.designSizeFormat = `Ukuran/format desain wajib diisi atau "${DESIGN_SIZE_FORMAT_UNKNOWN}".`;
    }

    const designFinalText = (input.designFinalText ?? "").trim();
    if (designFinalText.length === 0) {
      errors.designFinalText = `Teks final desain wajib diisi sebelum produksi atau "${DESIGN_FINAL_TEXT_UNKNOWN}".`;
    }

    // Mandatory design deadline (PRD §8.4 Desain: "Tenggat yang diminta: wajib").
    if (input.tenggat === null || input.tenggat === undefined) {
      errors.tenggat = "Tenggat desain wajib diisi untuk tiket kategori Desain.";
    }

    // Design brief completeness flag (PRD §10.4 / AC-022); optional but must be known.
    if (
      input.designBriefStatus !== undefined &&
      input.designBriefStatus !== null &&
      !DESIGN_BRIEF_STATUSES.includes(input.designBriefStatus)
    ) {
      errors.designBriefStatus = "Status kelengkapan brief desain tidak valid.";
    }

    // Design draft version linkage (PRD §10.4 / AC-023, AC-024): a revision must
    // reference a positive design draft version; absent means the first design draft (version 1).
    const designDraftVersion = input.designDraftVersion;
    if (
      designDraftVersion !== undefined &&
      designDraftVersion !== null &&
      (!Number.isInteger(designDraftVersion) || designDraftVersion < 1)
    ) {
      errors.designDraftVersion = "Nomor versi desain harus berupa bilangan bulat positif.";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Validates a partial ticket update (`PATCH /api/tickets/:id`, design doc §7.2 / PRD FR-013, FR-016).
 *
 * - Every provided field is validated on its own (partial updates skip absent fields);
 * - absent fields are never validated nor overwritten (no implicit defaults are injected);
 * - nullable fields accept explicit `null` to clear the stored value;
 * - design brief fields are intentionally out of scope for the generic update path (design
 *   workflow approval/revision flows own those fields).
 */
export function validateTicketUpdate(input: TicketUpdateInput): ValidationResult {
  const errors: Record<string, string> = {};
  const title = (input.title ?? "").trim();
  if (input.title !== undefined && (title.length < TITLE_MIN_LENGTH || title.length > TITLE_MAX_LENGTH)) {
    errors.title = `Judul harus terdiri dari ${TITLE_MIN_LENGTH} sampai ${TITLE_MAX_LENGTH} karakter.`;
  }

  const description = (input.description ?? "").trim();
  if (input.description !== undefined && description.length < DESCRIPTION_MIN_LENGTH) {
    errors.description = `Deskripsi harus minimal ${DESCRIPTION_MIN_LENGTH} karakter.`;
  }

  if (input.category !== undefined) {
    const category = input.category.trim();
    if (category.length === 0 || !(TICKET_CATEGORIES as readonly string[]).includes(category)) {
      errors.category = "Kategori tidak valid.";
    }
  }

  if (input.urgency !== undefined && !(INITIAL_TICKET_URGENCIES as readonly string[]).includes(input.urgency)) {
    errors.urgency = "Urgensi awal tidak valid.";
  }

  const priority = (input.priority ?? "").trim();
  if (input.priority !== undefined && priority.length === 0) {
    errors.priority = "Prioritas wajib diisi.";
  }

  if (input.tenggat !== undefined && input.tenggat !== null) {
    const tenggat = new Date(input.tenggat);
    if (Number.isNaN(tenggat.getTime())) {
      errors.tenggat = "Tenggat desain tidak valid.";
    }
  }

  if (input.assignee !== undefined) {
    const assignee = (input.assignee ?? "").trim();
    if (assignee.length > 120) {
      errors.assignee = "Penanggung jawab terlalu panjang.";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
