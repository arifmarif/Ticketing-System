import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  setupApiApp,
  stopApiApp,
  apiCall,
  loginToken,
  makeResolveRequester,
  makeVerifyLogin,
  requester,
  requesterB,
  itAgent,
  type ApiAppContext,
} from "./helpers";

interface TicketRow {
  id: number;
  nomor_tiket: string;
  judul: string;
  deskripsi: string;
  kategori: string;
  status: string;
  dampak: string | null;
  urgensi_awal: string;
  urgensi_triage: string | null;
  prioritas: string;
  lokasi: string | null;
  penanggung_jawab: string | null;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  first_assigned_at: Date | null;
  resolved_at: Date | null;
  closed_at: Date | null;
  tenggat: Date | null;
  cancelled_reason: string | null;
  reopen_reason: string | null;
  duplicate_of_ticket_id: string | null;
  design_output_type: string | null;
  design_purpose: string | null;
  design_size_format: string | null;
  design_final_text: string | null;
  design_materials: string | null;
  design_brief_status: string | null;
  design_draft_version: number | null;
}

const ticketRows: TicketRow[] = [
  {
    id: 1,
    nomor_tiket: "IT-2026-00001",
    judul: "Printer error",
    deskripsi: "Kertas tidak masuk kereta",
    kategori: "Printer",
    status: "Sedang dikerjakan",
    dampak: "Laporan tidak tiba",
    urgensi_awal: "Mendesak",
    urgensi_triage: "Tinggi",
    prioritas: "P1 - Kritis",
    lokasi: null,
    penanggung_jawab: "user-it-agent",
    created_by: "user-requester-a",
    created_at: new Date("2026-11-28T09:00:00Z"),
    updated_at: new Date("2026-11-28T10:00:00Z"),
    first_assigned_at: new Date("2026-11-28T09:30:00Z"),
    resolved_at: null,
    closed_at: null,
    tenggat: null,
    cancelled_reason: null,
    reopen_reason: null,
    duplicate_of_ticket_id: null,
    design_output_type: null,
    design_purpose: null,
    design_size_format: null,
    design_final_text: null,
    design_materials: null,
    design_brief_status: null,
    design_draft_version: null,
  },
  {
    id: 2,
    nomor_tiket: "IT-2026-00002",
    judul: "Gangguan jaringan di area 2",
    deskripsi: "Wi Fi ruang meeting tidak bisa dicapai",
    kategori: "Jaringan",
    status: "Baru",
    dampak: null,
    urgensi_awal: "Normal",
    urgensi_triage: null,
    prioritas: "Belum ditentukan",
    lokasi: null,
    penanggung_jawab: null,
    created_by: "user-requester-b",
    created_at: new Date("2026-11-28T08:00:00Z"),
    updated_at: new Date("2026-11-28T08:00:00Z"),
    first_assigned_at: null,
    resolved_at: null,
    closed_at: null,
    tenggat: null,
    cancelled_reason: null,
    reopen_reason: null,
    duplicate_of_ticket_id: null,
    design_output_type: null,
    design_purpose: null,
    design_size_format: null,
    design_final_text: null,
    design_materials: null,
    design_brief_status: null,
    design_draft_version: null,
  },
];

function validTicketBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Printer error",
    description: "Kertas tidak masuk kereta",
    category: "Printer",
    urgency: "Mendesak",
    ...overrides,
  };
}

describe("api tickets", () => {
  let ctx: ApiAppContext;

  beforeAll(async () => {
    ctx = await setupApiApp({ tickets: ticketRows });
  });

  afterAll(async () => {
    await stopApiApp(ctx.server);
  });

  describe("POST /api/tickets", () => {
    it("creates a ticket for the authenticated requester and dispatches the ticket_created notification", async () => {
      const createCtx = await setupApiApp({ tickets: [] });
      try {
        const create = await apiCall(createCtx.baseUrl, "POST", "/api/tickets", {
          token: await loginToken(createCtx, "user-requester-a"),
          body: validTicketBody(),
        });
        expect(create.status).toBe(201);
        expect(create.body).toMatchObject({
          ticket: {
            nomorTiket: "IT-2026-00001",
            status: "Baru",
            createdBy: "user-requester-a",
          },
        });
        expect(createCtx.sendEmail).toHaveBeenCalledTimes(1);
      } finally {
        await stopApiApp(createCtx.server);
      }
    });

    it("returns 422 with field errors when validation fails", async () => {
      const create = await apiCall(ctx.baseUrl, "POST", "/api/tickets", {
        token: await loginToken(ctx, "user-requester-a"),
        body: validTicketBody({ title: "Fix", description: "x" }),
      });
      expect(create.status).toBe(422);
      expect(create.body).toMatchObject({ errors: { title: expect.any(String) } });
    });
  });

  describe("GET /api/tickets", () => {
    it("scopes a requester to their own tickets only", async () => {
      const list = await apiCall(ctx.baseUrl, "GET", "/api/tickets", { token: await loginToken(ctx, "user-requester-a") });
      expect(list.status).toBe(200);
      const tickets = (list.body as { tickets: Array<{ nomorTiket: string }> }).tickets;
      expect(tickets).toHaveLength(1);
      expect(tickets[0]?.nomorTiket).toBe("IT-2026-00001");
    });

    it("lets staff search the whole office scope", async () => {
      const list = await apiCall(ctx.baseUrl, "GET", "/api/tickets", { token: await loginToken(ctx, "user-it-agent") });
      expect(list.status).toBe(200);
      const tickets = (list.body as { tickets: Array<{ nomorTiket: string }> }).tickets;
      expect(tickets).toHaveLength(2);
    });
  });

  describe("GET /api/tickets/:id", () => {
    it("returns the ticket detail to the owning requester", async () => {
      const detail = await apiCall(ctx.baseUrl, "GET", "/api/tickets/IT-2026-00001", { token: await loginToken(ctx, "user-requester-a") });
      expect(detail.status).toBe(200);
      expect((detail.body as { ticket: { nomorTiket: string } }).ticket.nomorTiket).toBe("IT-2026-00001");
    });

    it("returns 404 for an unknown ticket", async () => {
      const detail = await apiCall(ctx.baseUrl, "GET", "/api/tickets/IT-2099-99999", { token: await loginToken(ctx, "user-requester-a") });
      expect(detail.status).toBe(404);
    });

    it("returns 403 for a requester reading another requester ticket", async () => {
      const detail = await apiCall(ctx.baseUrl, "GET", "/api/tickets/IT-2026-00002", { token: await loginToken(ctx, "user-requester-a") });
      expect(detail.status).toBe(403);
    });
  });

  describe("POST /api/tickets/:id/transitions", () => {
    it("allows an IT agent to transition an active ticket to resolved with the mandatory resolution note", async () => {
      const transition = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
        token: await loginToken(ctx, "user-it-agent"),
        body: { to: "Selesai", context: { resolutionNote: "Toner printer diganti" } },
      });
      expect(transition.status).toBe(200);
      expect((transition.body as { ticket: { status: string } }).ticket.status).toBe("Selesai");
    });

    it("rejects a transition without the mandatory resolution note", async () => {
      const transition = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
        token: await loginToken(ctx, "user-it-agent"),
        body: { to: "Selesai", context: {} },
      });
      expect(transition.status).toBe(409);
      expect((transition.body as { error: string }).error).toContain("Catatan hasil penyelesaian wajib diisi");
    });

    it("rejects a requester performing a status transition", async () => {
      const transition = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
        token: await loginToken(ctx, "user-requester-a"),
        body: { to: "Dalam triage", context: {} },
      });
      expect(transition.status).toBe(403);
    });

    it("rejects an unknown target status", async () => {
      const transition = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
        token: await loginToken(ctx, "user-it-agent"),
        body: { to: "Status Tidak Ada", context: {} },
      });
      expect(transition.status).toBe(400);
    });

    it("persists resolved_at when transitioning to Selesai and returns the persisted lifecycle state", async () => {
      const resolveCtx = await setupApiApp({
        tickets: [{ ...ticketRows[0] }],
        now: () => new Date("2026-11-28T11:30:00Z"),
      });
      try {
        const transition = await apiCall(resolveCtx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
          token: await loginToken(resolveCtx, "user-it-agent"),
          body: { to: "Selesai", context: { resolutionNote: "Toner printer diganti" } },
        });
        expect(transition.status).toBe(200);
        const ticket = (transition.body as { ticket: { status: string; resolvedAt: string | null; closedAt: string | null } }).ticket;
        expect(ticket.status).toBe("Selesai");
        expect(ticket.resolvedAt).toBe("2026-11-28T11:30:00.000Z");
        expect(ticket.closedAt).toBeNull();
      } finally {
        await stopApiApp(resolveCtx.server);
      }
    });

    it("persists closed_at when transitioning to Ditutup and keeps the resolution timestamp", async () => {
      const closeCtx = await setupApiApp({
        tickets: [{ ...ticketRows[0], status: "Selesai" }],
        now: () => new Date("2026-11-28T12:00:00Z"),
      });
      try {
        const transition = await apiCall(closeCtx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
          token: await loginToken(closeCtx, "user-it-agent"),
          body: { to: "Ditutup", context: { resolutionNote: "Solusi diterapkan dan teruji" } },
        });
        expect(transition.status).toBe(200);
        const ticket = (transition.body as { ticket: { status: string; resolvedAt: string | null; closedAt: string | null } }).ticket;
        expect(ticket.status).toBe("Ditutup");
        expect(ticket.resolvedAt).toBe("2026-11-28T12:00:00.000Z");
        expect(ticket.closedAt).toBe("2026-11-28T12:00:00.000Z");
      } finally {
        await stopApiApp(closeCtx.server);
      }
    });

    it("does not clobber the recorded resolution timestamp when closing an already-resolved ticket", async () => {
      const closeResolvedCtx = await setupApiApp({
        tickets: [{ ...ticketRows[0], status: "Selesai", resolved_at: new Date("2026-11-28T11:30:00Z") }],
        now: () => new Date("2026-11-28T12:00:00Z"),
      });
      try {
        const transition = await apiCall(closeResolvedCtx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
          token: await loginToken(closeResolvedCtx, "user-it-agent"),
          body: { to: "Ditutup", context: { resolutionNote: "Solusi diterapkan dan teruji" } },
        });
        expect(transition.status).toBe(200);
        const ticket = (transition.body as { ticket: { status: string; resolvedAt: string | null; closedAt: string | null } }).ticket;
        expect(ticket.status).toBe("Ditutup");
        // Close-after-resolve must keep the original resolution timestamp and only stamp closed_at.
        expect(ticket.resolvedAt).toBe("2026-11-28T11:30:00.000Z");
        expect(ticket.closedAt).toBe("2026-11-28T12:00:00.000Z");
        expect(closeResolvedCtx.query).toHaveBeenCalledWith(expect.stringContaining("COALESCE(resolved_at, $3)"), expect.anything());
      } finally {
        await stopApiApp(closeResolvedCtx.server);
      }
    });

    it("persists the cancellation reason when transitioning to Dibatalkan", async () => {
      const transition = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00002/transitions", {
        token: await loginToken(ctx, "user-it-agent"),
        body: { to: "Dibatalkan", context: { cancelReason: "Tidak relevan pada kantor" } },
      });
      expect(transition.status).toBe(200);
      const ticket = (transition.body as { ticket: { status: string; cancelledReason: string | null } }).ticket;
      expect(ticket.status).toBe("Dibatalkan");
      expect(ticket.cancelledReason).toBe("Tidak relevan pada kantor");
    });

    it("clears resolved_at/closed_at and records the reopen reason when reopening a resolved ticket", async () => {
      const reopenCtx = await setupApiApp({ tickets: [{ ...ticketRows[0], status: "Selesai" }] });
      try {
        const reopen = await apiCall(reopenCtx.baseUrl, "POST", "/api/tickets/IT-2026-00001/transitions", {
          token: await loginToken(reopenCtx, "user-it-agent"),
          body: { to: "Sedang dikerjakan", context: { reopenReason: "Kendala masih ada setelah penyelesaian" } },
        });
        expect(reopen.status).toBe(200);
        const ticket = (reopen.body as { ticket: { status: string; resolvedAt: Date | null; closedAt: Date | null; reopenReason: string | null } }).ticket;
        expect(ticket.status).toBe("Sedang dikerjakan");
        expect(ticket.resolvedAt).toBeNull();
        expect(ticket.closedAt).toBeNull();
        expect(ticket.reopenReason).toBe("Kendala masih ada setelah penyelesaian");
      } finally {
        await stopApiApp(reopenCtx.server);
      }
    });
  });

  describe("PATCH /api/tickets/:id", () => {
    it("lets an IT agent assign a ticket through the update endpoint", async () => {
      const update = await apiCall(ctx.baseUrl, "PATCH", "/api/tickets/IT-2026-00002", {
        token: await loginToken(ctx, "user-it-agent"),
        body: { assignee: "user-it-agent" },
      });
      expect(update.status).toBe(200);
      expect((update.body as { ticket: { penanggungJawab: string | null } }).ticket.penanggungJawab).toBe("user-it-agent");
      expect(ctx.query).toHaveBeenCalledWith(expect.stringContaining("UPDATE tiket"), expect.arrayContaining(["user-it-agent"]));
    });

    it("lets an IT agent update ticket fields through the update endpoint", async () => {
      const update = await apiCall(ctx.baseUrl, "PATCH", "/api/tickets/IT-2026-00002", {
        token: await loginToken(ctx, "user-admin"),
        body: {
          title: "Gangguan jaringan di area 2 diperbaiki",
          description: "Gangguan jaringan meeting ruang sudah diperbaiki",
          category: "Jaringan",
          urgency: "Mendesak",
          priority: "P1 - Kritis",
        },
      });
      expect(update.status).toBe(200);
      const ticket = (update.body as { ticket: { judul: string; prioritas: string } }).ticket;
      expect(ticket.judul).toBe("Gangguan jaringan di area 2 diperbaiki");
      expect(ticket.prioritas).toBe("P1 - Kritis");
    });

    it("returns 422 with field errors for an invalid update payload", async () => {
      const update = await apiCall(ctx.baseUrl, "PATCH", "/api/tickets/IT-2026-00002", {
        token: await loginToken(ctx, "user-it-agent"),
        body: { title: "Fix" },
      });
      expect(update.status).toBe(422);
      expect(update.body).toMatchObject({ errors: { title: expect.any(String) } });
    });

    it("returns 403 for a requester updating a ticket", async () => {
      const update = await apiCall(ctx.baseUrl, "PATCH", "/api/tickets/IT-2026-00001", {
        token: await loginToken(ctx, "user-requester-a"),
        body: { title: "Permintaan baru perbaikan" },
      });
      expect(update.status).toBe(403);
    });

    it("returns 404 for an unknown ticket", async () => {
      const update = await apiCall(ctx.baseUrl, "PATCH", "/api/tickets/IT-2099-99999", {
        token: await loginToken(ctx, "user-it-agent"),
        body: { title: "Permintaan baru perbaikan" },
      });
      expect(update.status).toBe(404);
    });

    it("blocks staff updates on terminal tickets (write-after-close)", async () => {
      const terminalCtx = await setupApiApp({ tickets: [{ ...ticketRows[1], status: "Dibatalkan" }] });
      try {
        const update = await apiCall(terminalCtx.baseUrl, "PATCH", "/api/tickets/IT-2026-00002", {
          token: await loginToken(terminalCtx, "user-it-agent"),
          body: { title: "Permintaan baru perbaikan" },
        });
        expect(update.status).toBe(403);
      } finally {
        await stopApiApp(terminalCtx.server);
      }
    });
  });
});
