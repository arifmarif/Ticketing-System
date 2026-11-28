import { describe, it, expect, vi } from "vitest";
import { createTicket } from "../../src/tickets/create";
import type { AuthUser } from "../../src/auth/permissions";
import type { DbClient } from "../../src/db/client";

const requester: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };

function stubDb(): DbClient {
  const query = vi.fn(async () => ({ rows: [] }));
  return { query } as unknown as DbClient;
}

describe("createTicket", () => {
  it("creates a ticket with server-generated number and status Baru", async () => {
    const db = stubDb();
    const ticket = await createTicket({
      db,
      actor: requester,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    expect(ticket.nomorTiket).toBe("IT-2026-00001");
    expect(ticket.status).toBe("Baru");
    expect(ticket.createdBy).toBe("user-requester-a");
  });

  it("persists the ticket row and records the ticket_created activity", async () => {
    const db = stubDb();
    await createTicket({
      db,
      actor: requester,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO tiket"), expect.anything());
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO aktivitas"), expect.anything());
  });

  it("does not create a ticket when validation fails", async () => {
    const db = stubDb();
    await expect(
      createTicket({
        db,
        actor: requester,
        title: "Fix",
        description: "x",
        category: "Printer",
        urgency: "Mendesak",
      })
    ).rejects.toThrow();
    expect(db.query).not.toHaveBeenCalled();
  });

  it("rejects actors without create permission", async () => {
    const db = stubDb();
    await expect(
      createTicket({
        db,
        actor: itAgent,
        title: "Printer error",
        description: "Kertas tidak masuk kereta",
        category: "Printer",
        urgency: "Mendesak",
      })
    ).rejects.toThrow();
    expect(db.query).not.toHaveBeenCalled();
  });
});
