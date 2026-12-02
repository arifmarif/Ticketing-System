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

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO aktivitas"),
      [
        "IT-2026-00001",
        "petugas",
        "status_change",
        { status: "Baru" },
        { status: "Dalam triage" },
        "tiket ditinjau",
      ]
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("now()"),
      expect.anything()
    );
  });

  it("coerces optional before/after/reason to null and uses server time (now())", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const stubDb = { query } as unknown as DbClient;
    const input = {
      db: stubDb,
      ticketId: "IT-2026-00003",
      actor: "petugas",
      type: "assignment",
    } as unknown as ActivityInput;

    await recordActivity(input);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO aktivitas"),
      ["IT-2026-00003", "petugas", "assignment", null, null, null]
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("now()"),
      expect.anything()
    );
  });
});
