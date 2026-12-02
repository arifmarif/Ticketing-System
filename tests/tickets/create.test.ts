import { describe, it, expect, vi, type Mock } from "vitest";
import { createTicket } from "../../src/tickets/create";
import type { AuthUser } from "../../src/auth/permissions";
import type { DbClient, TransactionalDbClient } from "../../src/db/client";
import type { Ticket } from "../../src/domain/types";
import type { EmailSender } from "../../src/notifications/notifications";

const requester: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
const opsEmail = "ops@example.com";

function stubEmailSender(delivery: { delivered: boolean; error?: string | null } = { delivered: true }) {
  const sendEmail = vi.fn(async () => delivery);
  const sender = { sendEmail } as unknown as EmailSender;
  return { sender, sendEmail };
}

function stubDb() {
  const query = vi.fn(async (_text: string, _values?: unknown[]) => ({ rows: [] }));
  const client = { query } as unknown as TransactionalDbClient;
  client.withTransaction = vi.fn(
    async <T>(fn: (tx: DbClient) => Promise<T>): Promise<T> => fn(client),
  ) as unknown as TransactionalDbClient["withTransaction"];
  return { db: client, query };
}

describe("createTicket", () => {
  it("creates a ticket with server-generated number and status Baru", async () => {
    const { db } = stubDb();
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

  it("runs ticket insert and ticket_created activity inside a single transaction", async () => {
    const { db } = stubDb();
    await createTicket({
      db,
      actor: requester,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    const withTransactionMock = db.withTransaction as unknown as Mock;
    expect(withTransactionMock).toHaveBeenCalledTimes(1);
    const txFn = withTransactionMock.mock.calls[0]?.[0] as (tx: DbClient) => Promise<Ticket>;
    const ticketFromTx = await txFn(db);

    expect(ticketFromTx.nomorTiket).toBe("IT-2026-00001");
    expect(ticketFromTx.status).toBe("Baru");
  });

  it("persists the ticket row and records the ticket_created activity", async () => {
    const { db, query } = stubDb();
    await createTicket({
      db,
      actor: requester,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    expect(db.withTransaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO tiket"), expect.anything());
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO aktivitas"), expect.anything());
  });

  it("propagates transaction failure instead of leaving a partial ticket behind", async () => {
    const { db, query } = stubDb();
    vi.mocked(query).mockImplementation(async (text: string, _values?: unknown[]) => {
      if (String(text).includes("INSERT INTO aktivitas")) {
        throw new Error("database unavailable");
      }
      return { rows: [] };
    });

    await expect(
      createTicket({
        db,
        actor: requester,
        title: "Printer error",
        description: "Kertas tidak masuk kereta",
        category: "Printer",
        urgency: "Mendesak",
      }),
    ).rejects.toThrow("database unavailable");

    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO tiket"), expect.anything());
  });

  it("does not create a ticket when validation fails", async () => {
    const { db } = stubDb();
    await expect(
      createTicket({
        db,
        actor: requester,
        title: "Fix",
        description: "x",
        category: "Printer",
        urgency: "Mendesak",
      }),
    ).rejects.toThrow();
    expect(db.query).not.toHaveBeenCalled();
  });

  it("rejects staff without an on-behalf requester context", async () => {
    const { db } = stubDb();
    await expect(
      createTicket({
        db,
        actor: itAgent,
        title: "Printer error",
        description: "Kertas tidak masuk kereta",
        category: "Printer",
        urgency: "Mendesak",
      }),
    ).rejects.toThrow();
    expect(db.query).not.toHaveBeenCalled();
  });

  it("creates a ticket on behalf of a requester (design §7.2 / PRD §4.4 WAJIB)", async () => {
    const { db, query } = stubDb();
    const ticket = await createTicket({
      db,
      actor: itAgent,
      requester: requester,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    expect(ticket.status).toBe("Baru");
    expect(ticket.createdBy).toBe(requester.id);
    expect(db.withTransaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO tiket"), expect.anything());
  });

  it("rejects staff creating a ticket on behalf of another staff member (no impersonation)", async () => {
    const { db, query } = stubDb();
    await expect(
      createTicket({
        db,
        actor: itAgent,
        requester: itAgent,
        title: "Printer error",
        description: "Kertas tidak masuk kereta",
        category: "Printer",
        urgency: "Mendesak",
      }),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects staff creating a ticket on behalf of an inactive requester (fail closed, AC-010)", async () => {
    const { db, query } = stubDb();
    const inactiveRequester: AuthUser = { id: "user-requester-a", role: "requester", status: "inactive" };
    await expect(
      createTicket({
        db,
        actor: itAgent,
        requester: inactiveRequester,
        title: "Printer error",
        description: "Kertas tidak masuk kereta",
        category: "Printer",
        urgency: "Mendesak",
      }),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it("creates a design ticket with brief fields and mandatory design deadline", async () => {
    const { db, query } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requester,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designMaterials: "Mockup final",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });

    expect(ticket.status).toBe("Baru");
    expect(ticket.designDraftVersion).toBe(1);
    expect(ticket.designBriefStatus).toBe("Lengkap");
    expect(ticket.designOutputType).toBe("Banner");
    expect(ticket.designPurpose).toBe("Promosi event");
    expect(ticket.designFinalText).toBe("Belum final");
    expect(ticket.designMaterials).toBe("Mockup final");

    // Design-required fields are persisted on the design ticket row.
    expect(query).toHaveBeenCalledWith(expect.stringContaining("design_output_type"), expect.anything());
    expect(query).toHaveBeenCalledWith(expect.stringContaining("design_final_text"), expect.anything());
    expect(query).toHaveBeenCalledWith(expect.stringContaining("design_brief_status"), expect.anything());
  });

  it("does not persist a requester-supplied design priority without design consideration (AC-025)", async () => {
    const { db } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requester,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      priority: "Penting",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designMaterials: "Mockup final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });

    // AC-025: design priority is decided through the design approval flow, not from
    // requester input; the design deadline is not an approval and never auto-prioritys.
    expect(ticket.status).toBe("Baru");
    expect(ticket.prioritas).toBe("Belum ditentukan");
  });

  it("treats a requested design deadline as pending approval and never auto-assigns priority (AC-025)", async () => {
    const { db } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requester,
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

    // AC-025: the requested design deadline is not an approval and does not
    // determine priority; triage still owns the final priority.
    expect(ticket.tenggat).not.toBeNull();
    expect(ticket.status).toBe("Baru");
    expect(ticket.prioritas).toBe("Belum ditentukan");
  });

  it("creates design drafts as new versions without overwriting prior drafts (AC-023)", async () => {
    const { db, query } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requester,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });

    expect(ticket.designDraftVersion).toBe(1);

    const calls = vi.mocked(query).mock.calls as unknown as Array<[string, unknown[]?]>;
    const ticketInsert = calls.find(([text]) => typeof text === "string" && text.includes("INSERT INTO tiket"));
    expect(ticketInsert).toBeDefined();
    expect(String(ticketInsert?.[0])).not.toContain("UPDATE");
  });

  it("dispatches the ticket_created notification to the ops inbox after successful persistence (design §11.1/§11.2, PRD §9.1 step 7, FR-012)", async () => {
    const { db } = stubDb();
    const { sender, sendEmail } = stubEmailSender({ delivered: true });

    const ticket = await createTicket({
      db,
      actor: requester,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
      notifyDeps: { emailSender: sender, opsEmail },
    });

    expect(ticket.status).toBe("Baru");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const message = vi.mocked(sendEmail).mock.calls[0]?.[0];
    expect(message).toMatchObject({ to: opsEmail });
    expect(message?.subject).toContain(ticket.nomorTiket);
    // Design §11.2 / PRD §11.2 (WAJIB): notification content carries the login-required ticket link.
    expect(message?.body).toContain(`Link tiket (memerlukan login): http://localhost:3000/tickets/${ticket.nomorTiket}`);
  });

  it("records ticket_created notification delivery failure without blocking ticket persistence (NFR-005)", async () => {
    const { db } = stubDb();
    const { sender, sendEmail } = stubEmailSender({ delivered: false, error: "SMTP unreachable" });

    const ticket = await createTicket({
      db,
      actor: requester,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
      notifyDeps: { emailSender: sender, opsEmail },
    });

    // The ticket data was persisted; the delivery failure did not lose it (NFR-005).
    expect(ticket.nomorTiket).toBe("IT-2026-00001");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("does not dispatch the ticket_created notification when creation fails validation before persistence (NFR-003)", async () => {
    const { db } = stubDb();
    const { sender, sendEmail } = stubEmailSender({ delivered: true });

    await expect(
      createTicket({
        db,
        actor: requester,
        title: "Fix",
        description: "x",
        category: "Printer",
        urgency: "Mendesak",
        notifyDeps: { emailSender: sender, opsEmail },
      }),
    ).rejects.toThrow();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("persists design revision inputs on the next design draft version and links the revision (AC-024)", async () => {
    const { db, query } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requester,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designDraftVersion: 1,
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designMaterials: "Mockup final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });

    // AC-023: revising design draft version 1 creates design draft version 2 (no overwrite).
    expect(ticket.designDraftVersion).toBe(2);

    const calls = vi.mocked(query).mock.calls as unknown as Array<[string, unknown[]?]>;
    const activityInsert = calls.find(
      ([text]) => typeof text === "string" && text.includes("INSERT INTO aktivitas"),
    );
    expect(activityInsert).toBeDefined();
    const activityValues = (activityInsert?.[1] ?? []) as unknown[];
    expect(activityValues[2]).toBe("design_revision");
    expect(activityValues[3]).toEqual({ designDraftVersion: 1 });
    expect(activityValues[4]).toEqual(expect.objectContaining({ designDraftVersion: 2 }));
  });
});
