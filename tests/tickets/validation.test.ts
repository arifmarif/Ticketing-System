import { describe, it, expect } from "vitest";
import { validateTicketInput } from "../../src/tickets/validation";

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
});
