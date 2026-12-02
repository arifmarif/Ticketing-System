import { describe, it, expect } from "vitest";
import { generateTicketNumber } from "../../src/domain/ticket-number";
import type { DbClient } from "../../src/db/client";

describe("generateTicketNumber", () => {
  it("formats IT-YYYY-NNNNN", async () => {
    const stubDb = {} as unknown as DbClient;
    const num = await generateTicketNumber(stubDb, new Date("2026-11-28T09:00:00Z"));
    expect(num).toMatch(/^IT-2026-\d{5}$/);
  });
});
