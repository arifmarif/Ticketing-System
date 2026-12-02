import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { setupApiApp, stopApiApp, apiCall, loginToken, type ApiAppContext } from "./helpers";
import { MAX_FILE_SIZE_BYTES } from "../../src/attachments/attachments";

describe("api attachments", () => {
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
          status: "Baru",
          dampak: null,
          urgensi_awal: "Mendesak",
          urgensi_triage: null,
          prioritas: "Belum ditentukan",
          lokasi: null,
          penanggung_jawab: null,
          created_by: "user-requester-a",
          created_at: new Date("2026-11-28T09:00:00Z"),
          updated_at: new Date("2026-11-28T10:00:00Z"),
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
      ],
    });
  });

  afterAll(async () => {
    await stopApiApp(ctx.server);
  });

  it("rejects an oversized attachment upload without persisting", async () => {
    const upload = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/attachments", {
      token: await loginToken(ctx, "user-requester-a"),
      body: { fileName: "big.png", mimeType: "image/png", size: MAX_FILE_SIZE_BYTES + 1 },
    });
    expect(upload.status).toBe(422);
  });

  it("rejects an upload with a non-allowlist mime type", async () => {
    const upload = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/attachments", {
      token: await loginToken(ctx, "user-requester-a"),
      body: { fileName: "malware.exe", mimeType: "application/x-msdownload", size: 1024 },
    });
    expect(upload.status).toBe(422);
  });

  it("rejects storing an attachment on another requester ticket", async () => {
    const upload = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/attachments", {
      token: await loginToken(ctx, "user-requester-b"),
      body: { fileName: "screenshot.png", mimeType: "image/png", size: 2048, visibility: "public" },
    });
    // Ticket IT-2026-00001 belongs to requester-a, so requester-b may not attach.
    expect(upload.status).toBe(403);
  });

  it("stores a valid attachment for the ticket owner", async () => {
    const upload = await apiCall(ctx.baseUrl, "POST", "/api/tickets/IT-2026-00001/attachments", {
      token: await loginToken(ctx, "user-requester-a"),
      body: { fileName: "screenshot.png", mimeType: "image/png", size: 2048, visibility: "public" },
    });
    expect(upload.status).toBe(201);
    expect(upload.body).toMatchObject({
      attachment: { ticketId: "IT-2026-00001", originalFileName: "screenshot.png" },
    });
  });

  it("returns 404 when the attachment cannot be found", async () => {
    const download = await apiCall(ctx.baseUrl, "GET", "/api/tickets/IT-2026-00001/attachments/att-unknown", {
      token: await loginToken(ctx, "user-requester-a"),
    });
    expect(download.status).toBe(404);
  });
});
