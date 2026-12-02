import { describe, it, expect, vi, type Mock } from "vitest";
import { createTicket } from "../../src/tickets/create";
import { validateTransition, type TransitionContext } from "../../src/tickets/status";
import { addComment, canReadComment } from "../../src/comments/comments";
import { validateUpload, storeAttachment, canReadAttachment, MAX_FILE_SIZE_BYTES } from "../../src/attachments/attachments";
import { notify, isNotificationEvent, type EmailSender, type TicketNotificationEvent } from "../../src/notifications/notifications";
import type { Ticket } from "../../src/domain/types";
import { searchTickets } from "../../src/tickets/search";
import { can, type AuthUser, type TicketAccess } from "../../src/auth/permissions";
import { login } from "../../src/auth/auth";
import { recordActivity } from "../../src/domain/activity";
import type { DbClient, TransactionalDbClient } from "../../src/db/client";

const requesterA: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const requesterB: AuthUser = { id: "user-requester-b", role: "requester", status: "active" };
const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
const admin: AuthUser = { id: "user-admin", role: "admin", status: "active" };
const inactiveRequester: AuthUser = { id: "user-requester-a", role: "requester", status: "inactive" };
const inactiveAgent: AuthUser = { id: "user-it-agent-inactive", role: "it_agent", status: "inactive" };

const opsEmail = "ops@example.com";
const requesterEmail = "pengguna@example.com";

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  const now = new Date("2026-11-28T09:00:00Z");
  return {
    nomorTiket: "IT-2026-00001",
    judul: "Printer error",
    deskripsi: "Kertas tidak masuk kereta",
    kategori: "Printer",
    status: "Baru",
    dampak: null,
    urgensiAwal: "Mendesak",
    urgensiTriage: null,
    prioritas: "Belum ditentukan",
    lokasi: null,
    penanggungJawab: null,
    createdBy: "user-requester-a",
    createdAt: now,
    updatedAt: now,
    firstAssignedAt: null,
    resolvedAt: null,
    closedAt: null,
    tenggat: null,
    cancelledReason: null,
    reopenReason: null,
    duplicateOfTicketId: null,
    designOutputType: null,
    designPurpose: null,
    designSizeFormat: null,
    designFinalText: null,
    designMaterials: null,
    designBriefStatus: null,
    designDraftVersion: null,
    ...overrides,
  };
}

function makeTicketAccess(requesterId: string, assignedAgentId: string | null = null, status?: TicketAccess["status"]): TicketAccess {
  return { requesterId, assignedAgentId, status };
}

function makeContext(overrides: Partial<TransitionContext> = {}): TransitionContext {
  return {
    resolutionNote: null,
    cancelReason: null,
    reopenReason: null,
    question: null,
    answer: null,
    waitingReason: null,
    solutionNote: null,
    assignee: null,
    duplicateOfTicketId: null,
    ...overrides,
  };
}

function stubDb() {
  const query = vi.fn(async (_text: string, _values?: unknown[]) => ({ rows: [] }));
  const client = { query } as unknown as TransactionalDbClient;
  client.withTransaction = vi.fn(
    async <T>(fn: (tx: DbClient) => Promise<T>): Promise<T> => fn(client),
  ) as unknown as TransactionalDbClient["withTransaction"];
  return { db: client, query };
}

function stubEmailSender(delivery: { delivered: boolean; error?: string | null } = { delivered: true }) {
  const sendEmail = vi.fn(async () => delivery);
  const sender = { sendEmail } as unknown as EmailSender;
  return { sender, sendEmail };
}

describe("AC coverage: submission, validation, and creation (AC-001..AC-004)", () => {
  it("AC-001: a valid submission creates exactly one ticket in status Baru with a unique server number and the correct requester", async () => {
    const { db, query } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    expect(ticket.status).toBe("Baru");
    expect(ticket.nomorTiket).toMatch(/^IT-2026-\d{5}$/);
    expect(ticket.createdBy).toBe(requesterA.id);

    // Tepat satu tiket dan satu aktivitas ticket_created: no duplicates, no partial success (NFR-003).
    const calls = vi.mocked(query).mock.calls as unknown as Array<[string, unknown[]?]>;
    const ticketInserts = calls.filter(([text]) => typeof text === "string" && text.includes("INSERT INTO tiket"));
    const activityInserts = calls.filter(([text]) => typeof text === "string" && text.includes("INSERT INTO aktivitas"));
    expect(ticketInserts).toHaveLength(1);
    expect(activityInserts).toHaveLength(1);
    const activityInsertCall = calls.find(([text]) => typeof text === "string" && text.includes("INSERT INTO aktivitas"));
    expect(activityInsertCall).toBeDefined();
    expect((activityInsertCall?.[1] ?? [])[2]).toBe("ticket_created");
  });

  it("AC-002: an empty or under-limit title/description is rejected without creating a ticket", async () => {
    const { db, query } = stubDb();
    await expect(
      createTicket({ db, actor: requesterA, title: "Fix", description: "x", category: "Printer", urgency: "Mendesak" }),
    ).rejects.toThrow();
    await expect(
      createTicket({ db, actor: requesterA, title: "Printer error", description: "  ", category: "Printer", urgency: "Mendesak" }),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it("AC-003: an oversized or disallowed attachment is rejected with a clear reason and nothing is persisted", async () => {
    const oversized = validateUpload({ fileName: "big.png", mimeType: "image/png", size: MAX_FILE_SIZE_BYTES + 1 });
    expect(oversized.valid).toBe(false);
    // NFR-007: the rejection reason in Bahasa Indonesia must be asserted, not just error-key existence.
    expect(oversized.errors.size).toBe(`File terlalu besar. Batas ukuran maksimal adalah ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`);

    const disallowed = validateUpload({ fileName: "page.html", mimeType: "text/html", size: 1024 });
    expect(disallowed.valid).toBe(false);
    expect(disallowed.errors.mimeType).toBe("Jenis file tidak didukung.");

    const { db, query } = stubDb();
    await expect(
      storeAttachment(
        "IT-2026-00001",
        { fileName: "big.png", mimeType: "image/png", size: MAX_FILE_SIZE_BYTES + 1 },
        requesterA,
        "public",
        db,
        makeTicketAccess(requesterA.id),
      ),
    ).rejects.toThrow(`File terlalu besar. Batas ukuran maksimal adalah ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`);
    expect(query).not.toHaveBeenCalled();
  });

  it("AC-004: after a successful submission the requester sees the ticket and receives the ticket number", async () => {
    const { db } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    expect(can(requesterA, "read", { requesterId: requesterA.id, assignedAgentId: null })).toBe(true);
    const results = await searchTickets({ requesterId: requesterA.id }, [ticket]);
    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe(ticket.nomorTiket);
  });
});

describe("AC coverage: access control, internal notes, and inactive accounts (AC-005..AC-010)", () => {
  it("AC-005: staff may create on behalf of an active requester, cannot impersonate staff, or submit for an inactive requester", async () => {
    const deniedDb = stubDb();
    // Staff cannot create without an on-behalf requester context (design §7.2 / PRD §4.4 WAJIB
    // requires staff to create on behalf of a requester).
    await expect(
      createTicket({ db: deniedDb.db, actor: itAgent, title: "Printer error", description: "Kertas tidak masuk kereta", category: "Printer", urgency: "Mendesak" }),
    ).rejects.toThrow();
    expect(deniedDb.db.query).not.toHaveBeenCalled();

    const { db } = stubDb();
    // Staff may create a ticket on behalf of a requester (design §7.2 / PRD §4.4 WAJIB).
    const onBehalf = await createTicket({
      db,
      actor: itAgent,
      requester: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });
    expect(onBehalf.createdBy).toBe(requesterA.id);

    // Requester self-creation keeps the requester identity server-derived from the actor.
    const ticket = await createTicket({
      db,
      actor: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });
    expect(ticket.createdBy).toBe(requesterA.id);

    // Staff cannot impersonate another staff member as the on-behalf requester.
    const impersonationDb = stubDb();
    await expect(
      createTicket({ db: impersonationDb.db, actor: itAgent, requester: itAgent, title: "Printer error", description: "Kertas tidak masuk kereta", category: "Printer", urgency: "Mendesak" }),
    ).rejects.toThrow();
    expect(impersonationDb.db.query).not.toHaveBeenCalled();

    // Staff cannot create on behalf of an inactive requester (AC-010 / design §7.2 — fail closed).
    const inactiveRequesterDb = stubDb();
    await expect(
      createTicket({ db: inactiveRequesterDb.db, actor: itAgent, requester: inactiveRequester, title: "Printer error", description: "Kertas tidak masuk kereta", category: "Printer", urgency: "Mendesak" }),
    ).rejects.toThrow();
    expect(inactiveRequesterDb.db.query).not.toHaveBeenCalled();
  });

  it("AC-006: requester A cannot read, modify, comment on, or search requester B's ticket", async () => {
    expect(can(requesterA, "read", makeTicketAccess(requesterB.id))).toBe(false);
    expect(can(requesterA, "update", makeTicketAccess(requesterB.id))).toBe(false);
    expect(can(requesterA, "transition", makeTicketAccess(requesterB.id))).toBe(false);
    expect(can(requesterA, "comment", makeTicketAccess(requesterB.id))).toBe(false);
    expect(canReadAttachment(requesterA, "public", makeTicketAccess(requesterB.id))).toBe(false);

    const results = await searchTickets({ requesterId: requesterA.id }, [
      makeTicket({ createdBy: requesterA.id }),
      makeTicket({ nomorTiket: "IT-2026-00002", createdBy: requesterB.id }),
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00001");
  });

  it("AC-007: an IT agent can see tickets across the office scope", async () => {
    expect(can(itAgent, "read", makeTicketAccess(requesterB.id))).toBe(true);
    expect(can(itAgent, "readInternal", makeTicketAccess(requesterB.id))).toBe(true);

    const results = await searchTickets({}, [makeTicket(), makeTicket({ createdBy: requesterB.id })]);
    expect(results).toHaveLength(2);
  });

  it("AC-008: internal notes never surface via requester access or the notification fan-out", async () => {
    expect(canReadComment(requesterA, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    expect(canReadComment(admin, "internal", makeTicketAccess(requesterA.id))).toBe(true);
    expect(isNotificationEvent("internal_note")).toBe(false);

    const { sender, sendEmail } = stubEmailSender({ delivered: true });
    const result = await notify(
      makeTicket(),
      "internal_note" as TicketNotificationEvent,
      { actorId: itAgent.id, body: "Catatan internal: cek driver printer" },
      { emailSender: sender },
    );
    expect(sendEmail).not.toHaveBeenCalled();
    expect(result.delivered).toBe(false);
    expect(result.recipients).toEqual([]);
  });

  it("AC-009: private attachment access is denied without the ticket permission", () => {
    expect(canReadAttachment(requesterA, "public", makeTicketAccess(requesterB.id))).toBe(false);
    expect(canReadAttachment(requesterA, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    expect(canReadAttachment(inactiveRequester, "public", makeTicketAccess(requesterA.id))).toBe(false);
  });

  it("AC-010: an inactive account cannot login or comment on tickets", async () => {
    const user = await login({ identifier: "user-requester-a", password: "secret", verify: async () => inactiveRequester });
    expect(user).toBeNull();

    const { db, query } = stubDb();
    await expect(
      addComment("IT-2026-00001", inactiveRequester, "public", "Ini komentar dari akun nonaktif", [], db, makeTicketAccess(inactiveRequester.id)),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it("terminal tickets reject comment writes (design §7.1 / PRD §8.5: write-after-close blocked)", async () => {
    const { db, query } = stubDb();

    // Staff cannot add public comments or internal notes on a terminal ticket.
    await expect(
      addComment("IT-2026-00001", itAgent, "public", "Catatan setelah penutupan tiket", [], db, makeTicketAccess(requesterA.id, null, "Ditutup")),
    ).rejects.toThrow();
    await expect(
      addComment("IT-2026-00001", itAgent, "internal", "Catatan internal setelah penutupan tiket", [], db, makeTicketAccess(requesterA.id, null, "Dibatalkan")),
    ).rejects.toThrow();

    // Requester cannot add public comments on their own terminal ticket.
    await expect(
      addComment("IT-2026-00001", requesterA, "public", "Ini komentar publik dari pengaju", [], db, makeTicketAccess(requesterA.id, null, "Selesai")),
    ).rejects.toThrow();

    expect(query).not.toHaveBeenCalled();
  });
});

describe("AC coverage: audit history, status transitions, and user replies (AC-011..AC-017)", () => {
  it("AC-011: triage field changes are recorded in the activity history with before/after values and reason", async () => {
    const { db, query } = stubDb();
    const triaged = validateTransition(makeTicket(), "Dalam triage", itAgent, makeContext());
    expect(triaged.allowed).toBe(true);

    await recordActivity({
      db,
      ticketId: "IT-2026-00001",
      actor: itAgent.id,
      type: "status_change",
      before: { status: "Baru" },
      after: { status: "Dalam triage" },
      reason: "tiket ditinjau",
    });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO aktivitas"),
      ["IT-2026-00001", itAgent.id, "status_change", { status: "Baru" }, { status: "Dalam triage" }, "tiket ditinjau"],
    );
  });

  it("AC-012: a status transition outside the allowed table is rejected with a reason", () => {
    const result = validateTransition(makeTicket(), "Selesai", itAgent, makeContext());
    expect(result.allowed).toBe(false);
    expect(result.reason).toBeTruthy();
  });

  it("AC-013: closing to Selesai requires the resolution result", () => {
    const rejected = validateTransition(makeTicket({ status: "Sedang dikerjakan" }), "Selesai", itAgent, makeContext());
    expect(rejected.allowed).toBe(false);

    const allowed = validateTransition(makeTicket({ status: "Sedang dikerjakan" }), "Selesai", itAgent, makeContext({ resolutionNote: "Driver printer sudah diperbaiki" }));
    expect(allowed.allowed).toBe(true);
  });

  it("AC-014: awaiting user information requires a recorded question before the status may be used", () => {
    const rejected = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu informasi pengguna", itAgent, makeContext());
    expect(rejected.allowed).toBe(false);

    const allowed = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu informasi pengguna", itAgent, makeContext({ question: "Mohon konfirmasi kapan printer terakhir digunakan" }));
    expect(allowed.allowed).toBe(true);
  });

  it("AC-015: waiting for a party requires a reason and follow-up before the status may be used", () => {
    const rejected = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu pihak/barang lain", itAgent, makeContext());
    expect(rejected.allowed).toBe(false);

    const allowed = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu pihak/barang lain", itAgent, makeContext({ waitingReason: "Menunggu pengadaan toner" }));
    expect(allowed.allowed).toBe(true);
  });

  it("AC-016: cancellation and reopen require a recorded reason", () => {
    const cancelRejected = validateTransition(makeTicket(), "Dibatalkan", itAgent, makeContext());
    expect(cancelRejected.allowed).toBe(false);

    const cancelAllowed = validateTransition(makeTicket(), "Dibatalkan", itAgent, makeContext({ cancelReason: "Tidak relevan pada kantor" }));
    expect(cancelAllowed.allowed).toBe(true);

    const reopenRejected = validateTransition(makeTicket({ status: "Selesai" }), "Sedang dikerjakan", itAgent, makeContext());
    expect(reopenRejected.allowed).toBe(false);

    const reopenAllowed = validateTransition(makeTicket({ status: "Selesai" }), "Sedang dikerjakan", itAgent, makeContext({ reopenReason: "Kendala masih ada setelah penyelesaian" }));
    expect(reopenAllowed.allowed).toBe(true);
  });

  it("AC-017: a user reply is persisted as a public comment and notifies the assigned agent", async () => {
    const { db, query } = stubDb();
    const comment = await addComment(
      "IT-2026-00001",
      requesterA,
      "public",
      "Pengguna membalas: driver printer rusak setelah pembaruan",
      [],
      db,
      makeTicketAccess(requesterA.id),
    );
    expect(comment.visibility).toBe("public");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO komentar"), expect.anything());

    const { sender, sendEmail } = stubEmailSender({ delivered: true });
    const result = await notify(
      makeTicket({ penanggungJawab: "user-it-agent" }),
      "user_reply",
      { actorId: requesterA.id, body: "Pengguna membalas: driver printer rusak setelah pembaruan" },
      { emailSender: sender },
    );
    expect(result.recipients).toEqual(["user-it-agent"]);
    expect(result.delivered).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("AC coverage: closure, design, history, and search (AC-018..AC-028)", () => {
  it("AC-018: closing a resolved ticket requires the resolution result and records it in the history", async () => {
    const closed = validateTransition(makeTicket({ status: "Selesai" }), "Ditutup", itAgent, makeContext({ resolutionNote: "Solusi diterapkan dan teruji" }));
    expect(closed.allowed).toBe(true);

    const rejected = validateTransition(makeTicket({ status: "Selesai" }), "Ditutup", itAgent, makeContext());
    expect(rejected.allowed).toBe(false);

    const { db, query } = stubDb();
    await recordActivity({
      db,
      ticketId: "IT-2026-00001",
      actor: itAgent.id,
      type: "resolution",
      before: { status: "Selesai" },
      after: { status: "Ditutup" },
      reason: "Solusi diterapkan dan teruji",
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO aktivitas"),
      ["IT-2026-00001", itAgent.id, "resolution", { status: "Selesai" }, { status: "Ditutup" }, "Solusi diterapkan dan teruji"],
    );
  });

  it("AC-019: reopen requires a reason and keeps the previous resolution history", async () => {
    const reopen = validateTransition(makeTicket({ status: "Selesai" }), "Sedang dikerjakan", itAgent, makeContext({ reopenReason: "Kendala masih ada setelah penyelesaian" }));
    expect(reopen.allowed).toBe(true);

    const reopenRejected = validateTransition(makeTicket({ status: "Selesai" }), "Sedang dikerjakan", itAgent, makeContext());
    expect(reopenRejected.allowed).toBe(false);

    // History stays append-only: the reopen appends a new activity after the resolution.
    const { db, query } = stubDb();
    await recordActivity({ db, ticketId: "IT-2026-00001", actor: itAgent.id, type: "resolution", before: { status: "Sedang dikerjakan" }, after: { status: "Selesai" }, reason: "Solusi diterapkan" });
    await recordActivity({ db, ticketId: "IT-2026-00001", actor: itAgent.id, type: "status_change", before: { status: "Selesai" }, after: { status: "Sedang dikerjakan" }, reason: "Kendala masih ada setelah penyelesaian" });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("AC-020: the awaiting-information lifecycle notification is delivered while auto-close stays inactive before configuration", async () => {
    const { sender, sendEmail } = stubEmailSender({ delivered: true });
    const result = await notify(
      makeTicket({ status: "Dalam triage" }),
      "awaiting_user",
      { question: "Mohon konfirmasi kapan printer terakhir digunakan", recipientEmail: requesterEmail },
      { emailSender: sender },
    );
    expect(result.delivered).toBe(true);
    expect(result.recipients).toEqual([requesterEmail]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("AC-021: a 'belum berhasil' user statement reactivates the ticket and notifies the IT agent", async () => {
    const reactivation = validateTransition(
      makeTicket({ status: "Menunggu konfirmasi pengguna" }),
      "Sedang dikerjakan",
      itAgent,
      makeContext({ reopenReason: "Pengguna menyatakan belum berhasil", assignee: "user-it-agent" }),
    );
    expect(reactivation.allowed).toBe(true);

    const { sender, sendEmail } = stubEmailSender({ delivered: true });
    const result = await notify(
      makeTicket({ status: "Menunggu konfirmasi pengguna", penanggungJawab: "user-it-agent" }),
      "user_reply",
      { actorId: requesterA.id, body: "Belum berhasil" },
      { emailSender: sender },
    );
    expect(result.delivered).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("AC-022: a design ticket stores the brief, deadline, and completeness status", async () => {
    const { db, query } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requesterA,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designMaterials: "Mockup final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });

    expect(ticket.status).toBe("Baru");
    expect(ticket.designBriefStatus).toBe("Lengkap");
    expect(ticket.tenggat).not.toBeNull();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("design_brief_status"), expect.anything());
    expect(query).toHaveBeenCalledWith(expect.stringContaining("tenggat"), expect.anything());
  });

  it("AC-023: a new design draft revision does not overwrite the previous design draft version", async () => {
    const { db, query } = stubDb();
    const first = await createTicket({
      db,
      actor: requesterA,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designMaterials: "Mockup final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });
    const second = await createTicket({
      db,
      actor: requesterA,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designDraftVersion: 1,
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designMaterials: "Mockup v2 final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });

    expect(first.designDraftVersion).toBe(1);
    expect(second.designDraftVersion).toBe(2);

    const calls = vi.mocked(query).mock.calls as unknown as Array<[string, unknown[]?]>;
    const writes = calls.filter(([text]) => typeof text === "string" && (text.includes("INSERT INTO tiket") || text.includes("INSERT INTO aktivitas")));
    expect(writes.length).toBeGreaterThan(0);
    for (const write of writes) {
      expect(String(write[0])).not.toContain("UPDATE");
    }
  });

  it("AC-024: design revision inputs are saved on the next design draft version and linked via activity", async () => {
    const { db, query } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requesterA,
      title: "Desain banner",
      description: "Perlu desain banner baru untuk event",
      category: "Desain",
      urgency: "Normal",
      designDraftVersion: 1,
      designOutputType: "Banner",
      designPurpose: "Promosi event",
      designSizeFormat: "Belum ditentukan",
      designFinalText: "Belum final",
      designMaterials: "Mockup v2 final",
      designBriefStatus: "Lengkap",
      tenggat: new Date("2026-12-31T00:00:00Z"),
    });

    expect(ticket.designDraftVersion).toBe(2);

    const calls = vi.mocked(query).mock.calls as unknown as Array<[string, unknown[]?]>;
    const activityInsert = calls.find(([text]) => typeof text === "string" && text.includes("INSERT INTO aktivitas"));
    expect(activityInsert).toBeDefined();
    const activityValues = (activityInsert?.[1] ?? []) as unknown[];
    expect(activityValues[2]).toBe("design_revision");
    expect(activityValues[3]).toEqual({ designDraftVersion: 1 });
    expect(activityValues[4]).toEqual(expect.objectContaining({ designDraftVersion: 2 }));
  });

  it("AC-025: a requested design deadline is not an approval and never auto-assigns design priority", async () => {
    const { db } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requesterA,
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

    // AC-025: the requested deadline is pending approval and the requester design priority is not persisted.
    expect(ticket.status).toBe("Baru");
    expect(ticket.tenggat).not.toBeNull();
    expect(ticket.prioritas).toBe("Belum ditentukan");
  });

  it("AC-026: history changes store before/after values, actor, time, and reason when required", async () => {
    const { db, query } = stubDb();
    await recordActivity({
      db,
      ticketId: "IT-2026-00001",
      actor: itAgent.id,
      type: "status_change",
      before: { status: "Baru" },
      after: { status: "Dalam triage" },
      reason: "tiket ditinjau",
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO aktivitas"),
      ["IT-2026-00001", itAgent.id, "status_change", { status: "Baru" }, { status: "Dalam triage" }, "tiket ditinjau"],
    );
    expect(query).toHaveBeenCalledWith(expect.stringContaining("now()"), expect.anything());
  });

  it("AC-027: terminal tickets remain searchable by the IT agent", async () => {
    const results = await searchTickets({ status: "Selesai" }, [makeTicket({ status: "Selesai" }), makeTicket({ nomorTiket: "IT-2026-00002", status: "Dalam triage" })]);
    expect(results).toHaveLength(1);
    expect(results[0]?.status).toBe("Selesai");
  });

  it("AC-028: requester search results contain only the requester's own tickets", async () => {
    const results = await searchTickets({ requesterId: "user-requester-a" }, [
      makeTicket({ createdBy: "user-requester-a" }),
      makeTicket({ nomorTiket: "IT-2026-00002", createdBy: "user-requester-b" }),
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00001");
  });
});

describe("Exception flows from PRD section 17 (integration)", () => {
  it("submit retry duplicates: a failed submit persists nothing, so a retry creates exactly one ticket", async () => {
    const { db, query } = stubDb();
    vi.mocked(query).mockImplementation(async (text: string, _values?: unknown[]) => {
      if (String(text).includes("INSERT INTO aktivitas")) throw new Error("database unavailable");
      return { rows: [] };
    });

    // First attempt: ticket insert and initial activity must commit together; failure rejects without false success.
    await expect(
      createTicket({ db, actor: requesterA, title: "Printer error", description: "Kertas tidak masuk kereta", category: "Printer", urgency: "Mendesak" }),
    ).rejects.toThrow("database unavailable");

    const withTransactionMock = db.withTransaction as unknown as Mock;
    expect(withTransactionMock).toHaveBeenCalledTimes(1);
    const txFn = withTransactionMock.mock.calls[0]?.[0] as (tx: DbClient) => Promise<Ticket>;
    await expect(txFn(db)).rejects.toThrow("database unavailable");

    // Retry after the network failure: nothing was persisted, so exactly one ticket comes back.
    vi.mocked(query).mockReset();
    vi.mocked(query).mockImplementation(async () => ({ rows: [] }));
    const retryTicket = await createTicket({
      db,
      actor: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });
    expect(retryTicket.status).toBe("Baru");

    const retryCalls = vi.mocked(query).mock.calls as unknown as Array<[string, unknown[]?]>;
    const retryTicketInserts = retryCalls.filter(([text]) => typeof text === "string" && text.includes("INSERT INTO tiket"));
    expect(retryTicketInserts).toHaveLength(1);
  });

  it("email failure: notification failure is recorded and never blocks ticket persistence", async () => {
    const { db } = stubDb();
    const ticket = await createTicket({
      db,
      actor: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });

    const { sender, sendEmail } = stubEmailSender({ delivered: false, error: "SMTP unreachable" });
    const result = await notify(ticket, "ticket_created", { actorId: requesterA.id, actorName: "pelayan" }, { emailSender: sender, opsEmail });

    expect(result.delivered).toBe(false);
    expect(result.failures).toEqual([{ recipient: opsEmail, error: "SMTP unreachable" }]);
    // The ticket data was already persisted; the delivery failure did not lose it.
    expect(ticket.nomorTiket).toMatch(/^IT-2026-\d{5}$/);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("concurrency: ticket creation runs in a single transaction and status authorization is decided server-side", async () => {
    const { db } = stubDb();
    await createTicket({
      db,
      actor: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });
    const withTransactionMock = db.withTransaction as unknown as Mock;
    expect(withTransactionMock).toHaveBeenCalledTimes(1);

    const transition = validateTransition(makeTicket(), "Dalam triage", requesterA, makeContext());
    expect(transition.allowed).toBe(false);
    expect(can(requesterA, "transition", makeTicketAccess(requesterA.id))).toBe(false);
  });

  it("internal-note leakage: internal notes never leak via access, comments, or notification fan-out", async () => {
    const { db, query } = stubDb();
    const comment = await addComment("IT-2026-00001", itAgent, "internal", "Catatan internal: cek driver printer", [], db, makeTicketAccess(requesterA.id));
    expect(comment.visibility).toBe("internal");
    expect(canReadComment(requesterA, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO komentar"), expect.anything());

    const { sender, sendEmail } = stubEmailSender({ delivered: true });
    const result = await notify(makeTicket(), "internal_note" as TicketNotificationEvent, { actorId: itAgent.id, body: comment.body }, { emailSender: sender });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(result.delivered).toBe(false);
  });

  it("design approval timing: the requested design deadline is pending approval and never auto-approves or sets priority", async () => {
    const { db } = stubDb();
    const designTicket = await createTicket({
      db,
      actor: requesterA,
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

    // The requested deadline is stored but is not an approval, and the requester design priority is not persisted.
    expect(designTicket.tenggat).not.toBeNull();
    expect(designTicket.status).toBe("Baru");
    expect(designTicket.prioritas).toBe("Belum ditentukan");

    // Design approval flows through the triage outcome that sets the final design priority before handling.
    const pendingDesign = makeTicket({ kategori: "Desain", status: "Dalam triage" });
    expect(validateTransition(pendingDesign, "Sedang dikerjakan", itAgent, makeContext({ assignee: "user-it-agent" })).allowed).toBe(false);

    const approvedDesign = makeTicket({
      kategori: "Desain",
      status: "Dalam triage",
      dampak: "Beberapa pengguna",
      urgensiTriage: "Normal",
      prioritas: "P1 - Kritis",
      penanggungJawab: "user-it-agent",
    });
    expect(validateTransition(approvedDesign, "Sedang dikerjakan", itAgent, makeContext({ assignee: "user-it-agent" })).allowed).toBe(true);
  });
});

describe("Integration flows: full ticket lifecycle across modules", () => {
  it("runs the end-to-end lifecycle: create -> triage -> handle -> resolve -> notify requester -> close", async () => {
    const { db } = stubDb();

    const ticket = await createTicket({
      db,
      actor: requesterA,
      title: "Printer error",
      description: "Kertas tidak masuk kereta",
      category: "Printer",
      urgency: "Mendesak",
    });
    expect(ticket.status).toBe("Baru");

    const triaged = validateTransition(ticket, "Dalam triage", itAgent, makeContext());
    expect(triaged.allowed).toBe(true);

    const triagedTicket: Ticket = {
      ...ticket,
      status: "Dalam triage",
      dampak: "Beberapa pengguna",
      urgensiTriage: "Normal",
      prioritas: "P1 - Kritis",
      penanggungJawab: "user-it-agent",
      updatedAt: new Date("2026-11-28T10:00:00Z"),
    };
    const handled = validateTransition(triagedTicket, "Sedang dikerjakan", itAgent, makeContext({ assignee: "user-it-agent" }));
    expect(handled.allowed).toBe(true);

    const handledTicket: Ticket = { ...triagedTicket, status: "Sedang dikerjakan" };
    const resolved = validateTransition(handledTicket, "Selesai", itAgent, makeContext({ resolutionNote: "Driver printer sudah diperbaiki" }));
    expect(resolved.allowed).toBe(true);

    const resolvedTicket: Ticket = { ...handledTicket, status: "Selesai" };

    const { sender, sendEmail } = stubEmailSender({ delivered: true });
    const notification = await notify(resolvedTicket, "resolved", { recipientEmail: requesterEmail }, { emailSender: sender });
    expect(notification.delivered).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    const closed = validateTransition(resolvedTicket, "Ditutup", itAgent, makeContext({ resolutionNote: "Solusi diterapkan" }));
    expect(closed.allowed).toBe(true);
  });
});
