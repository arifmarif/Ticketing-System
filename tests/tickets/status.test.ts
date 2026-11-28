import { describe, it, expect } from "vitest";
import { ALLOWED_TRANSITIONS, validateTransition, type TransitionContext } from "../../src/tickets/status";
import type { AuthUser } from "../../src/auth/permissions";
import type { Ticket, TicketStatus } from "../../src/domain/types";

const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
const requester: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const inactiveAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "inactive" };

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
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
    createdAt: new Date("2026-11-28T08:00:00Z"),
    updatedAt: new Date("2026-11-28T08:00:00Z"),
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

describe("status transitions", () => {
  it("rejects unlisted transition", () => {
    const result = validateTransition(makeTicket({ status: "Baru" }), "Selesai", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("rejects unknown target statuses without falling through to allowed", () => {
    const result = validateTransition(makeTicket({ status: "Baru" }), "Status Tidak Dikenal" as unknown as TicketStatus, itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("rejects transition to Selesai when resolution note is empty", () => {
    const result = validateTransition(makeTicket({ status: "Sedang dikerjakan" }), "Selesai", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows transition to Selesai when the resolution note is present", () => {
    const result = validateTransition(makeTicket({ status: "Sedang dikerjakan" }), "Selesai", itAgent, makeContext({
      resolutionNote: "Driver printer sudah diperbaiki",
    }));
    expect(result.allowed).toBe(true);
  });

  it("allows triaging a new ticket into Dalam triage", () => {
    const result = validateTransition(makeTicket(), "Dalam triage", itAgent, makeContext());
    expect(result.allowed).toBe(true);
  });

  it("rejects cancelling a ticket without a reason", () => {
    const result = validateTransition(makeTicket(), "Dibatalkan", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows cancelling a ticket with a recorded reason", () => {
    const result = validateTransition(makeTicket(), "Dibatalkan", itAgent, makeContext({
      cancelReason: "Tidak relevan pada kantor",
    }));
    expect(result.allowed).toBe(true);
  });

  it("allows marking a duplicate ticket with a cancel reason and main ticket link (FR-014)", () => {
    const result = validateTransition(makeTicket(), "Dibatalkan", itAgent, makeContext({
      cancelReason: "Kendala sudah dilaporkan pada tiket utama",
      duplicateOfTicketId: "IT-2026-00002",
    }));
    expect(result.allowed).toBe(true);
  });

  it("rejects marking a duplicate ticket without the main ticket link (FR-014)", () => {
    const result = validateTransition(makeTicket(), "Dibatalkan", itAgent, makeContext({
      cancelReason: "Kendala sudah dilaporkan pada tiket utama",
      duplicateOfTicketId: "",
    }));
    expect(result.allowed).toBe(false);
  });

  it("rejects status transitions from requesters", () => {
    const result = validateTransition(makeTicket(), "Dalam triage", requester, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("rejects status transitions from inactive agents", () => {
    const result = validateTransition(makeTicket(), "Dalam triage", inactiveAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("rejects transitions from a cancelled terminal ticket", () => {
    const result = validateTransition(makeTicket({ status: "Dibatalkan" }), "Sedang dikerjakan", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows a recorded reopen from Selesai back to Sedang dikerjakan", () => {
    const result = validateTransition(makeTicket({ status: "Selesai" }), "Sedang dikerjakan", itAgent, makeContext({
      reopenReason: "Kendala masih ada setelah penyelesaian",
    }));
    expect(result.allowed).toBe(true);
  });

  it("rejects a reopen from Selesai without a reason", () => {
    const result = validateTransition(makeTicket({ status: "Selesai" }), "Sedang dikerjakan", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows closing a resolved ticket when the resolution is recorded", () => {
    const result = validateTransition(makeTicket({ status: "Selesai" }), "Ditutup", itAgent, makeContext({
      resolutionNote: "Solusi diterapkan dan teruji",
    }));
    expect(result.allowed).toBe(true);
  });

  it("rejects closing a resolved ticket when the resolution is empty", () => {
    const result = validateTransition(makeTicket({ status: "Selesai" }), "Ditutup", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows returning to triage after the user answer is recorded", () => {
    const result = validateTransition(makeTicket({ status: "Menunggu informasi pengguna" }), "Dalam triage", itAgent, makeContext({
      answer: "Driver printer rusak setelah pembaruan terakhir",
    }));
    expect(result.allowed).toBe(true);
  });

  it("rejects returning to triage without a recorded answer", () => {
    const result = validateTransition(makeTicket({ status: "Menunggu informasi pengguna" }), "Dalam triage", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("rejects awaiting user information without a question", () => {
    const result = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu informasi pengguna", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows awaiting user information with a recorded question", () => {
    const result = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu informasi pengguna", itAgent, makeContext({
      question: "Mohon konfirmasi kapan printer terakhir digunakan",
    }));
    expect(result.allowed).toBe(true);
  });

  it("rejects waiting for a party without reason and follow-up", () => {
    const result = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu pihak/barang lain", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows waiting for a party with reason and follow-up", () => {
    const result = validateTransition(makeTicket({ status: "Dalam triage" }), "Menunggu pihak/barang lain", itAgent, makeContext({
      waitingReason: "Menunggu pengadaan toner",
    }));
    expect(result.allowed).toBe(true);
  });

  it("rejects awaiting user confirmation without a solution note", () => {
    const result = validateTransition(makeTicket({ status: "Sedang dikerjakan" }), "Menunggu konfirmasi pengguna", itAgent, makeContext());
    expect(result.allowed).toBe(false);
  });

  it("allows awaiting user confirmation with a solution note", () => {
    const result = validateTransition(makeTicket({ status: "Sedang dikerjakan" }), "Menunggu konfirmasi pengguna", itAgent, makeContext({
      solutionNote: "Solusi sudah diuji pada perangkat terpasang",
    }));
    expect(result.allowed).toBe(true);
  });

  it("allows handling a ticket only after triage outcome is set (FR-013)", () => {
    const triagedTicket = makeTicket({
      status: "Dalam triage",
      dampak: "Keseluruhan departemen",
      urgensiTriage: "Normal",
      prioritas: "Penting",
      penanggungJawab: "user-it-agent",
    });
    const allowedResult = validateTransition(triagedTicket, "Sedang dikerjakan", itAgent, makeContext({
      assignee: "user-it-agent",
    }));
    expect(allowedResult.allowed).toBe(true);

    const incompleteTriage = makeTicket({ status: "Dalam triage" });
    const rejectedResult = validateTransition(incompleteTriage, "Sedang dikerjakan", itAgent, makeContext({
      assignee: "user-it-agent",
    }));
    expect(rejectedResult.allowed).toBe(false);
  });

  it("requires an assignee before assigning or starting handling", () => {
    const triagedTicket = makeTicket({
      status: "Dalam triage",
      dampak: "Keseluruhan departemen",
      urgensiTriage: "Normal",
      prioritas: "Penting",
      penanggungJawab: null,
    });

    const unassignedResult = validateTransition(triagedTicket, "Ditugaskan", itAgent, makeContext({ assignee: null }));
    expect(unassignedResult.allowed).toBe(false);

    const assignedResult = validateTransition(triagedTicket, "Ditugaskan", itAgent, makeContext({
      assignee: "user-it-agent",
    }));
    expect(assignedResult.allowed).toBe(true);
  });

  it("exposes only design-approved transitions", () => {
    expect(ALLOWED_TRANSITIONS["Baru"]).toContain("Dalam triage");
    expect(ALLOWED_TRANSITIONS["Baru"]).toContain("Dibatalkan");
    expect(ALLOWED_TRANSITIONS["Baru"]).not.toContain("Selesai");
    expect(ALLOWED_TRANSITIONS["Selesai"]).toContain("Ditutup");
    expect(ALLOWED_TRANSITIONS["Selesai"]).toContain("Sedang dikerjakan");
    expect(ALLOWED_TRANSITIONS["Ditutup"]).toContain("Sedang dikerjakan");
    expect(ALLOWED_TRANSITIONS["Dibatalkan"]).toEqual([]);
  });
});
