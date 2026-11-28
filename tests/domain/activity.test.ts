import { describe, it, expect, vi } from "vitest";
import { recordActivity } from "../../src/domain/activity";
import type { ActivityInput, DbClient } from "../../src/domain/types";

describe("recordActivity", () => {
  it("writes an activity row with before/after/reason", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const stubDb = { query } as unknown as DbClient;
    const input = {
      db: stubDb,
      ticketId: "IT-2026-00001",
      actor: "petugas",
      type: "status_change",
      before: { status: "Baru" },
      after: { status: "Dalam triage" },
      reason: "tiket ditinjau",
    } as unknown as ActivityInput;

    await recordActivity(input);

    expect(query).toHaveBeenCalled();
  });
});
