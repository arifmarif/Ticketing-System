import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { setupApiApp, stopApiApp, apiCall, loginToken, type ApiAppContext } from "./helpers";

describe("api comments", () => {
  let ctx: ApiAppContext;

  beforeAll(async () => {
    ctx = await setupApiApp({
      tickets: [
        {
          id: 1,
          nomor_tiket: "IT-2026-00001",
          judul: "Printer error",
          deskripsi: "Kertas tidak masuk kereta",
          kategori: "Printer",
          status: "Sedang dikerjakan",
          dampak: null,
          urgensi_awal: "Mendesak",
          urgensi_triage: null,
          prioritas: "Belum ditentukan",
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
      ],
    });
  });

  afterAll(async () => {
    await stopApiApp(ctx.server);
  });

  it("lists visible comments for the ticket owner", async () => {
    const list = await apiCall(ctx.baseUrl, "GET", "/api/tickets/IT-2026-00001/comments", { token: await loginToken(ctx, "user-requester-a") });
    expect(list.status).toBe(200);
    const comments = (list.body as { comments: unknown[] }).comments;
    expect(Array.isArray(comments)).toBe(true);
  });

  it("rejects a comment with an empty body before persisting", async () => {
    const comment = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/comments", {
      token: await loginToken(ctx, "user-requester-a"),
      body: { visibility: "public", body: "   " },
    });
    expect(comment.status).toBe(422);
  });

  it("allows the requester to add a public comment on their own ticket", async () => {
    const comment = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/comments", {
      token: await loginToken(ctx, "user-requester-a"),
      body: { visibility: "public", body: "Ini komentar publik dari pengaju" },
    });
    expect(comment.status).toBe(201);
    expect(comment.body).toMatchObject({
      comment: { visibility: "public", body: "Ini komentar publik dari pengaju" },
    });
  });

  it("rejects a requester adding an internal note", async () => {
    const comment = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/comments", {
      token: await loginToken(ctx, "user-requester-a"),
      body: { visibility: "internal", body: "Catatan internal: cek driver printer" },
    });
    expect(comment.status).toBe(403);
  });

  it("allows the IT agent to add an internal note on an active ticket", async () => {
    const comment = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/comments", {
      token: await loginToken(ctx, "user-it-agent"),
      body: { visibility: "internal", body: "Catatan internal: cek driver printer" },
    });
    expect(comment.status).toBe(201);
    expect(comment.body).toMatchObject({
      comment: { visibility: "internal" },
    });
  });

  it("rejects an unknown ticket comment target", async () => {
    const comment = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2099-99999/comments", {
      token: await loginToken(ctx, "user-requester-a"),
      body: { visibility: "public", body: "Komentar pada tiket tak ada" },
    });
    expect(comment.status).toBe(404);
  });
});
