import { describe, it, expect } from "vitest";
import { validateTicketInput } from "../../src/tickets/validation";
import type { DesignBriefStatus } from "../../src/domain/types";

describe("ticket validation", () => {
  it("rejects title shorter than 5 chars", () => {
    expect(validateTicketInput({ title: "Fix" }).valid).toBe(false);
  });

  it("rejects description under 10 chars", () => {
    expect(validateTicketInput({ description: "x" }).valid).toBe(false);
  });

  it("accepts a complete valid submission", () => {
    const result = validateTicketInput({
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
  });

  it("rejects a title longer than 120 chars", () => {
    const result = validateTicketInput({
      title: "a".repeat(121),
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Normal",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.title).toBeDefined();
  });

  it("rejects a description under 10 chars after trimming", () => {
    const result = validateTicketInput({
      title: "Printer error",
      description: "  x  ",
      category: "Printer",
      urgency: "Normal",
    });
    expect(result.valid).toBe(false);
  });

  it("rejects a missing category", () => {
    const result = validateTicketInput({
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      urgency: "Normal",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.category).toBeDefined();
  });

  it("rejects an unknown category", () => {
    const result = validateTicketInput({
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Kategori tidak tersedia",
      urgency: "Normal",
    });
    expect(result.valid).toBe(false);
  });

  it("rejects a missing urgency", () => {
    const result = validateTicketInput({
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.urgency).toBeDefined();
  });

  it("accepts a title of exactly 5 chars and a description of exactly 10 chars", () => {
    const result = validateTicketInput({
      title: "Error",
      description: "1234567890",
      category: "Printer",
      urgency: "Normal",
    });
    expect(result.valid).toBe(true);
  });

  it("rejects a design ticket without the mandatory design deadline", () => {
    const result = validateTicketInput({
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.tenggat).toBeDefined();
  });

  it("rejects design tickets missing required design fields", () => {
    const result = validateTicketInput({
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designFinalText: "Belum final",
      designSizeFormat: "Belum ditentukan",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.designPurpose).toBeDefined();
  });

  it("accepts a design ticket with required design fields and mandatory design deadline", () => {
    const result = validateTicketInput({
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
  });

  it("accepts a design ticket with an explicit complete brief status", () => {
    const result = validateTicketInput({
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designBriefStatus: "Lengkap" as DesignBriefStatus,
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });
    expect(result.valid).toBe(true);
  });

  it("rejects a design draft revision version that is not a positive integer", () => {
    const result = validateTicketInput({
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designDraftVersion: 0,
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.designDraftVersion).toBeDefined();
  });

  it("accepts a design draft revision version of 1 with required design fields and mandatory design deadline", () => {
    const result = validateTicketInput({
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designDraftVersion: 1,
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
  });

  it("rejects an unknown design brief status", () => {
    const result = validateTicketInput({
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designBriefStatus: "Tidak tahu" as DesignBriefStatus,
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.designBriefStatus).toBeDefined();
  });
});
