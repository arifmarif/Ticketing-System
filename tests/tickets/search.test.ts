import { describe, it, expect } from "vitest";
import {
  searchTickets,
  buildQueue,
  priorityRank,
  isOverdue,
  type TicketSearchFilters,
} from "../../src/tickets/search";
import type { Ticket, TicketStatus } from "../../src/domain/types";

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

describe("ticket search and filters", () => {
  it("returns all tickets when no filters are provided", async () => {
    const tickets = [makeTicket(), makeTicket({ nomorTiket: "IT-2026-00002", judul: "Jaringan down" })];

    const results = await searchTickets({}, tickets);

    expect(results).toHaveLength(2);
  });

  it("filters by status", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", status: "Baru" }),
      makeTicket({ nomorTiket: "IT-2026-00002", status: "Sedang dikerjakan" }),
    ];

    const results = await searchTickets({ status: "Sedang dikerjakan" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00002");
  });

  it("filters by category", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", kategori: "Printer" }),
      makeTicket({ nomorTiket: "IT-2026-00002", kategori: "Jaringan" }),
    ];

    const results = await searchTickets({ category: "Jaringan" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.kategori).toBe("Jaringan");
  });

  it("filters by final priority", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", prioritas: "Belum ditentukan" }),
      makeTicket({ nomorTiket: "IT-2026-00002", prioritas: "P1 - Kritis" }),
    ];

    const results = await searchTickets({ prioritas: "P1 - Kritis" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.prioritas).toBe("P1 - Kritis");
  });

  it("filters by assigned agent", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", penanggungJawab: "user-it-agent" }),
      makeTicket({ nomorTiket: "IT-2026-00002", penanggungJawab: "user-it-agent-2" }),
    ];

    const results = await searchTickets({ penanggungJawab: "user-it-agent" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00001");
  });

  it("filters by location", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", lokasi: "Ruang Server" }),
      makeTicket({ nomorTiket: "IT-2026-00002", lokasi: "Gudang" }),
    ];

    const results = await searchTickets({ lokasi: "Ruang Server" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.lokasi).toBe("Ruang Server");
  });

  it("filters by created date range", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", createdAt: new Date("2026-11-27T08:00:00Z") }),
      makeTicket({ nomorTiket: "IT-2026-00002", createdAt: new Date("2026-11-29T08:00:00Z") }),
    ];

    const results = await searchTickets(
      { createdFrom: new Date("2026-11-28T00:00:00Z") },
      tickets,
    );

    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00002");
  });

  it("filters by design deadline range", async () => {
    const tickets = [
      makeTicket({
        nomorTiket: "IT-2026-00001",
        kategori: "Desain",
        prioritas: "Belum ditentukan",
        tenggat: new Date("2026-11-15T00:00:00Z"),
      }),
      makeTicket({
        nomorTiket: "IT-2026-00002",
        kategori: "Desain",
        prioritas: "Belum ditentukan",
        tenggat: new Date("2026-12-15T00:00:00Z"),
      }),
    ];

    const results = await searchTickets(
      { kategori: "Desain", tenggatFrom: new Date("2026-12-01T00:00:00Z") },
      tickets,
    );

    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00002");
  });

  it("free-text search matches the ticket number", async () => {
    const tickets = [makeTicket(), makeTicket({ nomorTiket: "IT-2026-00002", judul: "Jaringan down" })];

    const results = await searchTickets({ search: "IT-2026-00002" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00002");
  });

  it("free-text search matches title or description", async () => {
    const tickets = [makeTicket(), makeTicket({ nomorTiket: "IT-2026-00002", judul: "Jaringan down", deskripsi: "VPN gateway tidak merespon" })];

    const results = await searchTickets({ search: "VPN gateway" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00002");
  });

  it("free-text search is case-insensitive and trims input", async () => {
    const tickets = [makeTicket()];

    const results = await searchTickets({ search: "  printer error  " }, tickets);

    expect(results).toHaveLength(1);
  });

  it("returns no tickets when the free-text search does not match", async () => {
    const tickets = [makeTicket()];

    const results = await searchTickets({ search: "printer sedang rusak" }, tickets);

    expect(results).toHaveLength(0);
  });

  it("scopes requester searches to the requester's own tickets (AC-028)", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", createdBy: "user-requester-a" }),
      makeTicket({ nomorTiket: "IT-2026-00002", createdBy: "user-requester-b" }),
    ];

    const results = await searchTickets({ requesterId: "user-requester-a" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.nomorTiket).toBe("IT-2026-00001");
  });

  it("keeps terminal tickets findable via search (AC-027)", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", status: "Selesai" }),
      makeTicket({ nomorTiket: "IT-2026-00002", status: "Dalam triage" }),
    ];

    const results = await searchTickets({ status: "Selesai" }, tickets);

    expect(results).toHaveLength(1);
    expect(results[0]?.status).toBe("Selesai");
  });
});

describe("buildQueue ordering", () => {
  it("sorts tickets by priority descending (high priority first)", async () => {
    const tickets = [
      makeTicket({ nomorTiket: "IT-2026-00001", prioritas: "Belum ditentukan" }),
      makeTicket({ nomorTiket: "IT-2026-00002", prioritas: "P4 - Rendah" }),
      makeTicket({ nomorTiket: "IT-2026-00003", prioritas: "P3 - Normal" }),
      makeTicket({ nomorTiket: "IT-2026-00004", prioritas: "P2 - Tinggi" }),
      makeTicket({ nomorTiket: "IT-2026-00005", prioritas: "P1 - Kritis" }),
    ];

    const queue = await buildQueue(tickets);

    expect(queue.map((ticket) => ticket.nomorTiket)).toEqual([
      "IT-2026-00005",
      "IT-2026-00004",
      "IT-2026-00003",
      "IT-2026-00002",
      "IT-2026-00001",
    ]);
  });

  it("orders the oldest un-triaged tickets first", async () => {
    const tickets = [
      makeTicket({
        nomorTiket: "IT-2026-00002",
        status: "Baru",
        createdAt: new Date("2026-11-28T08:00:00Z"),
      }),
      makeTicket({
        nomorTiket: "IT-2026-00001",
        status: "Baru",
        createdAt: new Date("2026-11-27T08:00:00Z"),
      }),
    ];

    const queue = await buildQueue(tickets);

    expect(queue.map((ticket) => ticket.nomorTiket)).toEqual(["IT-2026-00001", "IT-2026-00002"]);
  });

  it("orders design tickets by nearest design deadline", async () => {
    const tickets = [
      makeTicket({
        nomorTiket: "IT-2026-00001",
        kategori: "Desain",
        prioritas: "Belum ditentukan",
        tenggat: new Date("2026-12-01T00:00:00Z"),
      }),
      makeTicket({
        nomorTiket: "IT-2026-00002",
        kategori: "Desain",
        prioritas: "Belum ditentukan",
        tenggat: new Date("2026-11-30T00:00:00Z"),
      }),
    ];

    const queue = await buildQueue(tickets);

    expect(queue.map((ticket) => ticket.nomorTiket)).toEqual(["IT-2026-00002", "IT-2026-00001"]);
  });

  it("surfaces overdue design tickets ahead of upcoming design deadlines", async () => {
    const tickets = [
      makeTicket({
        nomorTiket: "IT-2026-00001",
        kategori: "Desain",
        prioritas: "Belum ditentukan",
        tenggat: new Date("2026-11-20T00:00:00Z"),
      }),
      makeTicket({
        nomorTiket: "IT-2026-00002",
        kategori: "Desain",
        prioritas: "Belum ditentukan",
        tenggat: new Date("2026-12-20T00:00:00Z"),
      }),
    ];

    const queue = await buildQueue(tickets, new Date("2026-11-28T09:00:00Z"));

    expect(queue.map((ticket) => ticket.nomorTiket)).toEqual(["IT-2026-00001", "IT-2026-00002"]);
  });

  it("keeps terminal tickets in the queue and sorts them by priority", async () => {
    const tickets = [
      makeTicket({
        nomorTiket: "IT-2026-00001",
        status: "Selesai",
        prioritas: "P2 - Tinggi",
      }),
      makeTicket({
        nomorTiket: "IT-2026-00002",
        status: "Baru",
        prioritas: "P1 - Kritis",
      }),
    ];

    const queue = await buildQueue(tickets);

    expect(queue.map((ticket) => ticket.nomorTiket)).toEqual(["IT-2026-00002", "IT-2026-00001"]);
  });
});

describe("priorityRank", () => {
  it("ranks design priorities from critical to low", () => {
    expect(priorityRank("P1 - Kritis")).toBe(1);
    expect(priorityRank("P2 - Tinggi")).toBe(2);
    expect(priorityRank("P3 - Normal")).toBe(3);
    expect(priorityRank("P4 - Rendah")).toBe(4);
  });

  it("ranks un-prioritized tickets below triaged priorities", () => {
    expect(priorityRank("Belum ditentukan")).toBeGreaterThan(priorityRank("P4 - Rendah"));
    expect(priorityRank("Belum ditentukan")).toBeGreaterThan(priorityRank("P1 - Kritis"));
    expect(priorityRank(null)).toBeGreaterThan(priorityRank("P4 - Rendah"));
  });
});

describe("isOverdue", () => {
  it("flags design tickets whose design deadline has passed", () => {
    const overdueDesign = makeTicket({ kategori: "Desain", tenggat: new Date("2026-11-20T00:00:00Z") });
    const upcomingDesign = makeTicket({ kategori: "Desain", tenggat: new Date("2026-12-20T00:00:00Z") });
    const normalTicket = makeTicket({ kategori: "Printer", tenggat: null });

    expect(isOverdue(overdueDesign, new Date("2026-11-28T09:00:00Z"))).toBe(true);
    expect(isOverdue(upcomingDesign, new Date("2026-11-28T09:00:00Z"))).toBe(false);
    expect(isOverdue(normalTicket, new Date("2026-11-28T09:00:00Z"))).toBe(false);
  });
});
