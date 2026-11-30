import { describe, it, expect, vi, type Mock } from "vitest";
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENTS_PER_TICKET,
  MAX_FILE_SIZE_BYTES,
  canReadAttachment,
  canWriteAttachment,
  getAttachment,
  storeAttachment,
  validateUpload,
  type Attachment,
  type AttachmentFile,
} from "../../src/attachments/attachments";
import { type AuthUser, type TicketAccess } from "../../src/auth/permissions";
import type { DbClient, TransactionalDbClient } from "../../src/db/client";

const requesterA: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const requesterB: AuthUser = { id: "user-requester-b", role: "requester", status: "active" };
const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
const admin: AuthUser = { id: "user-admin", role: "admin", status: "active" };
const inactiveRequester: AuthUser = { id: "user-requester-a", role: "requester", status: "inactive" };

function makeTicketAccess(
  requesterId: string,
  assignedAgentId: string | null = null,
  status?: TicketAccess["status"],
): TicketAccess {
  return { requesterId, assignedAgentId, status };
}

function stubDb(count = 0) {
  const query = vi.fn(async (text: string, _values?: unknown[]) => {
    if (String(text).includes("COUNT")) {
      return { rows: [{ count }] };
    }
    return { rows: [] };
  });
  const client = { query } as unknown as TransactionalDbClient;
  client.withTransaction = vi.fn(
    async <T>(fn: (tx: DbClient) => Promise<T>): Promise<T> => fn(client),
  ) as unknown as TransactionalDbClient["withTransaction"];
  return { db: client, query };
}

function stubAttachmentRows(row: Record<string, unknown> | null) {
  const query = vi.fn(async () => ({ rows: row === null ? [] : [row] }));
  const db = { query } as unknown as DbClient;
  return { db, query };
}

const pngFile: AttachmentFile = { fileName: "screenshot.png", mimeType: "image/png", size: 2048 };

const attachmentId = "att-001";

const storedAttachmentRow = {
  id: attachmentId,
  ticket_id: "IT-2026-00001",
  uploaded_by: "user-requester-a",
  original_file_name: "screenshot.png",
  mime_type: "image/png",
  size_bytes: 2048,
  storage_key: "att/0f4a9c1d2e3b4f5a6c7d8e9f0a1b2c3d4e5f60718",
  visibility: "public",
  created_at: new Date("2026-11-28T09:00:00Z"),
};

describe("attachments and file security", () => {
  describe("validateUpload", () => {
    it("accepts a file within the size and mime allowlist limits", () => {
      const result = validateUpload(pngFile);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it("accepts a pdf file within the size limit", () => {
      const result = validateUpload({ fileName: "error-report.pdf", mimeType: "application/pdf", size: 5000 });
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it("accepts a file of exactly the 10 MB maximum size", () => {
      const result = validateUpload({ fileName: "ok.png", mimeType: "image/png", size: MAX_FILE_SIZE_BYTES });
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it("rejects a file larger than the 10 MB maximum size", () => {
      const result = validateUpload({ fileName: "big.png", mimeType: "image/png", size: MAX_FILE_SIZE_BYTES + 1 });
      expect(result.valid).toBe(false);
      expect(result.errors.size).toBeDefined();
    });

    it("rejects a file whose mime type is not on the allowlist", () => {
      const result = validateUpload({ fileName: "malware.exe", mimeType: "application/x-msdownload", size: 1024 });
      expect(result.valid).toBe(false);
      expect(result.errors.mimeType).toBeDefined();
    });

    it("rejects a file with an html mime type", () => {
      const result = validateUpload({ fileName: "page.html", mimeType: "text/html", size: 1024 });
      expect(result.valid).toBe(false);
      expect(result.errors.mimeType).toBeDefined();
    });

    it("rejects when the ticket already has the maximum of 5 attachments", () => {
      const result = validateUpload(pngFile, MAX_ATTACHMENTS_PER_TICKET);
      expect(result.valid).toBe(false);
      expect(result.errors.limit).toBeDefined();
    });

    it("accepts when the ticket has fewer than the maximum attachments", () => {
      const result = validateUpload(pngFile, MAX_ATTACHMENTS_PER_TICKET - 1);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it("exposes the allowlist used by validation", () => {
      expect(ALLOWED_ATTACHMENT_MIME_TYPES).toContain("image/png");
      expect(ALLOWED_ATTACHMENT_MIME_TYPES).toContain("application/pdf");
    });
  });

  describe("canReadAttachment", () => {
    it("staff can read any attachment", () => {
      expect(canReadAttachment(itAgent, "public", makeTicketAccess(requesterA.id))).toBe(true);
      expect(canReadAttachment(admin, "public", makeTicketAccess(requesterB.id))).toBe(true);
    });

    it("requester can read a public attachment on own ticket", () => {
      expect(canReadAttachment(requesterA, "public", makeTicketAccess(requesterA.id))).toBe(true);
    });

    it("requester cannot read a public attachment on another requester ticket", () => {
      expect(canReadAttachment(requesterA, "public", makeTicketAccess(requesterB.id))).toBe(false);
    });

    it("requester cannot read an internal attachment", () => {
      expect(canReadAttachment(requesterA, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    });

    it("staff can read an internal attachment", () => {
      expect(canReadAttachment(itAgent, "internal", makeTicketAccess(requesterA.id))).toBe(true);
      expect(canReadAttachment(admin, "internal", makeTicketAccess(requesterB.id))).toBe(true);
    });

    it("inactive users cannot read attachments", () => {
      expect(canReadAttachment(inactiveRequester, "public", makeTicketAccess(requesterA.id))).toBe(false);
      expect(canReadAttachment(inactiveRequester, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    });
  });

  describe("canWriteAttachment", () => {
    it("staff can write public and internal attachments", () => {
      expect(canWriteAttachment(itAgent, "public", makeTicketAccess(requesterA.id))).toBe(true);
      expect(canWriteAttachment(itAgent, "internal", makeTicketAccess(requesterA.id))).toBe(true);
      expect(canWriteAttachment(admin, "public", makeTicketAccess(requesterB.id))).toBe(true);
    });

    it("requester can write a public attachment on own ticket", () => {
      expect(canWriteAttachment(requesterA, "public", makeTicketAccess(requesterA.id))).toBe(true);
    });

    it("requester can write a public attachment on own still-active ticket", () => {
      expect(canWriteAttachment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Baru"))).toBe(true);
      expect(canWriteAttachment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Sedang dikerjakan"))).toBe(true);
    });

    it("requester cannot write an attachment on another requester ticket", () => {
      expect(canWriteAttachment(requesterA, "public", makeTicketAccess(requesterB.id))).toBe(false);
    });

    it("requester cannot write an internal attachment", () => {
      expect(canWriteAttachment(requesterA, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    });

    it("requester cannot write an attachment on own terminal ticket (design §7.2 / PRD §8.5: write-after-close blocked)", () => {
      expect(canWriteAttachment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Ditutup"))).toBe(false);
      expect(canWriteAttachment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Dibatalkan"))).toBe(false);
      expect(canWriteAttachment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Selesai"))).toBe(false);
    });

    it("staff can write an attachment on an active ticket but not on a terminal ticket (design §7.1 / PRD §8.5)", () => {
      expect(canWriteAttachment(itAgent, "public", makeTicketAccess(requesterA.id, null, "Sedang dikerjakan"))).toBe(true);
      expect(canWriteAttachment(admin, "public", makeTicketAccess(requesterB.id, null, "Baru"))).toBe(true);
      expect(canWriteAttachment(itAgent, "internal", makeTicketAccess(requesterA.id, null, "Dalam triage"))).toBe(true);
      expect(canWriteAttachment(itAgent, "public", makeTicketAccess(requesterA.id, null, "Ditutup"))).toBe(false);
      expect(canWriteAttachment(itAgent, "internal", makeTicketAccess(requesterA.id, null, "Dibatalkan"))).toBe(false);
    });

    it("inactive users cannot write attachments", () => {
      expect(canWriteAttachment(inactiveRequester, "public", makeTicketAccess(requesterA.id))).toBe(false);
      expect(canWriteAttachment(inactiveRequester, "public", makeTicketAccess(requesterA.id, null, "Ditutup"))).toBe(false);
    });
  });

  describe("storeAttachment", () => {
    it("stores a valid attachment with private server-generated storage key", async () => {
      const { db, query } = stubDb(0);
      const stored = await storeAttachment(
        "IT-2026-00001",
        pngFile,
        requesterA,
        "public",
        db,
        makeTicketAccess(requesterA.id),
      );

      expect(stored).not.toBeNull();
      expect(stored?.ticketId).toBe("IT-2026-00001");
      expect(stored?.uploadedBy).toBe(requesterA.id);
      expect(stored?.originalFileName).toBe("screenshot.png");
      expect(stored?.mimeType).toBe("image/png");
      expect(stored?.size).toBe(2048);
      expect(stored?.visibility).toBe("public");
      expect(stored?.createdAt).toBeInstanceOf(Date);
      // Private storage: server-generated key, never derived from the user-supplied filename.
      expect(stored?.storageKey).toMatch(/^att\//);
      expect(stored?.storageKey).not.toContain("screenshot");
      // No public permanent link is created (design decision #4).
      expect(stored).not.toHaveProperty("publicUrl");
      expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO lampiran"), expect.anything());
    });

    it("generates a unique storage key per stored attachment", async () => {
      const { db } = stubDb(0);
      const first = await storeAttachment("IT-2026-00001", pngFile, requesterA, "public", db, makeTicketAccess(requesterA.id));
      const second = await storeAttachment("IT-2026-00001", pngFile, requesterA, "public", db, makeTicketAccess(requesterA.id));

      expect(first?.storageKey).not.toBe(second?.storageKey);
    });

    it("rejects an oversized file without persisting anything", async () => {
      const { db, query } = stubDb(0);
      await expect(
        storeAttachment(
          "IT-2026-00001",
          { fileName: "big.png", mimeType: "image/png", size: MAX_FILE_SIZE_BYTES + 1 },
          requesterA,
          "public",
          db,
          makeTicketAccess(requesterA.id),
        ),
      ).rejects.toThrow();

      expect(query).not.toHaveBeenCalled();
    });

    it("rejects a disallowed mime type without persisting anything", async () => {
      const { db, query } = stubDb(0);
      await expect(
        storeAttachment(
          "IT-2026-00001",
          { fileName: "page.html", mimeType: "text/html", size: 1024 },
          requesterA,
          "public",
          db,
          makeTicketAccess(requesterA.id),
        ),
      ).rejects.toThrow();

      expect(query).not.toHaveBeenCalled();
    });

    it("rejects storing when the ticket already reached the max attachment count", async () => {
      const { db, query } = stubDb(MAX_ATTACHMENTS_PER_TICKET);
      await expect(
        storeAttachment(
          "IT-2026-00001",
          pngFile,
          requesterA,
          "public",
          db,
          makeTicketAccess(requesterA.id),
        ),
      ).rejects.toThrow();

      const withTransactionMock = db.withTransaction as unknown as Mock;
      expect(withTransactionMock).toHaveBeenCalledTimes(1);

      expect(query).toHaveBeenCalledWith(expect.stringContaining("COUNT"), expect.anything());
      expect(query).not.toHaveBeenCalledWith(expect.stringContaining("INSERT INTO lampiran"), expect.anything());
    });

    it("runs the attachment limit check and insert inside a single transaction", async () => {
      const { db, query } = stubDb(0);
      const stored = await storeAttachment(
        "IT-2026-00001",
        pngFile,
        requesterA,
        "public",
        db,
        makeTicketAccess(requesterA.id),
      );

      expect(stored).not.toBeNull();

      const withTransactionMock = db.withTransaction as unknown as Mock;
      expect(withTransactionMock).toHaveBeenCalledTimes(1);
      const txFn = withTransactionMock.mock.calls[0]?.[0] as (tx: DbClient) => Promise<Attachment>;
      const result = await txFn(db);
      expect(result).not.toBeNull();

      const calls = vi.mocked(query).mock.calls as unknown as Array<[string, unknown[]?]>;
      const countCall = calls.find(([text]) => typeof text === "string" && text.includes("SELECT COUNT(*) AS count"));
      const insertCall = calls.find(([text]) => typeof text === "string" && text.includes("INSERT INTO lampiran"));
      expect(countCall).toBeDefined();
      expect(insertCall).toBeDefined();
    });

    it("allows the requester to store an attachment on own ticket", async () => {
      const { db } = stubDb(0);
      const stored = await storeAttachment(
        "IT-2026-00001",
        pngFile,
        requesterA,
        "public",
        db,
        makeTicketAccess(requesterA.id),
      );
      expect(stored).not.toBeNull();
    });

    it("allows the IT agent to store an internal attachment on any ticket", async () => {
      const { db } = stubDb(0);
      const stored = await storeAttachment(
        "IT-2026-00001",
        pngFile,
        itAgent,
        "internal",
        db,
        makeTicketAccess(requesterB.id),
      );
      expect(stored).not.toBeNull();
    });

    it("rejects a requester storing an internal attachment", async () => {
      const { db, query } = stubDb(0);
      await expect(
        storeAttachment(
          "IT-2026-00001",
          pngFile,
          requesterA,
          "internal",
          db,
          makeTicketAccess(requesterA.id),
        ),
      ).rejects.toThrow();
      expect(query).not.toHaveBeenCalled();
    });

    it("rejects a requester storing an attachment on another requester ticket", async () => {
      const { db, query } = stubDb(0);
      await expect(
        storeAttachment(
          "IT-2026-00001",
          pngFile,
          requesterA,
          "public",
          db,
          makeTicketAccess(requesterB.id),
        ),
      ).rejects.toThrow();
      expect(query).not.toHaveBeenCalled();
    });

    it("rejects a requester storing an attachment on a terminal ticket without persisting anything (design §7.2 / PRD §8.5)", async () => {
      const { db, query } = stubDb(0);
      await expect(
        storeAttachment(
          "IT-2026-00001",
          pngFile,
          requesterA,
          "public",
          db,
          makeTicketAccess(requesterA.id, null, "Ditutup"),
        ),
      ).rejects.toThrow();
      expect(query).not.toHaveBeenCalled();
    });

    it("rejects a staff storing an attachment on a terminal ticket without persisting anything (design §7.1 / PRD §8.5)", async () => {
      const { db, query } = stubDb(0);
      await expect(
        storeAttachment(
          "IT-2026-00001",
          pngFile,
          itAgent,
          "public",
          db,
          makeTicketAccess(requesterA.id, null, "Dibatalkan"),
        ),
      ).rejects.toThrow();
      expect(query).not.toHaveBeenCalled();
    });

    it("allows a requester storing an attachment on own still-active ticket", async () => {
      const { db } = stubDb(0);
      const stored = await storeAttachment(
        "IT-2026-00001",
        pngFile,
        requesterA,
        "public",
        db,
        makeTicketAccess(requesterA.id, null, "Baru"),
      );
      expect(stored).not.toBeNull();
    });
  });

  describe("getAttachment", () => {
    it("returns the stored attachment for the ticket owner", async () => {
      const { db } = stubAttachmentRows(storedAttachmentRow);
      const attachment = await getAttachment(
        "IT-2026-00001",
        attachmentId,
        requesterA,
        db,
        makeTicketAccess(requesterA.id),
      );

      expect(attachment).not.toBeNull();
      expect(attachment?.id).toBe(attachmentId);
      expect(attachment?.ticketId).toBe("IT-2026-00001");
      expect(attachment?.uploadedBy).toBe("user-requester-a");
      expect(attachment?.originalFileName).toBe("screenshot.png");
      expect(attachment?.mimeType).toBe("image/png");
      expect(attachment?.size).toBe(2048);
      expect(attachment?.storageKey).toBe(storedAttachmentRow.storage_key);
      expect(attachment?.visibility).toBe("public");
      expect(attachment?.createdAt).toBeInstanceOf(Date);
    });

    it("returns null when the attachment does not exist", async () => {
      const { db } = stubAttachmentRows(null);
      const attachment = await getAttachment(
        "IT-2026-00001",
        "att-unknown",
        requesterA,
        db,
        makeTicketAccess(requesterA.id),
      );
      expect(attachment).toBeNull();
    });

    it("returns null for a requester reading another requester ticket attachment", async () => {
      const { db } = stubAttachmentRows(storedAttachmentRow);
      const attachment = await getAttachment(
        "IT-2026-00001",
        attachmentId,
        requesterA,
        db,
        makeTicketAccess(requesterB.id),
      );
      expect(attachment).toBeNull();
    });

    it("returns null for an inactive user", async () => {
      const { db } = stubAttachmentRows(storedAttachmentRow);
      const attachment = await getAttachment(
        "IT-2026-00001",
        attachmentId,
        inactiveRequester,
        db,
        makeTicketAccess(requesterA.id),
      );
      expect(attachment).toBeNull();
    });

    it("returns null for a requester reading an internal attachment", async () => {
      const { db } = stubAttachmentRows({ ...storedAttachmentRow, visibility: "internal" });
      const attachment = await getAttachment(
        "IT-2026-00001",
        attachmentId,
        requesterA,
        db,
        makeTicketAccess(requesterA.id),
      );
      expect(attachment).toBeNull();
    });

    it("returns an internal attachment to the IT staff", async () => {
      const { db } = stubAttachmentRows({ ...storedAttachmentRow, visibility: "internal" });
      const attachment = await getAttachment(
        "IT-2026-00001",
        attachmentId,
        itAgent,
        db,
        makeTicketAccess(requesterA.id),
      );
      expect(attachment).not.toBeNull();
      expect(attachment?.visibility).toBe("internal");
    });

    it("returns an attachment to staff for any requester ticket", async () => {
      const { db } = stubAttachmentRows(storedAttachmentRow);
      const attachment = await getAttachment(
        "IT-2026-00001",
        attachmentId,
        itAgent,
        db,
        makeTicketAccess(requesterB.id),
      );
      expect(attachment).not.toBeNull();
      expect(attachment?.ticketId).toBe("IT-2026-00001");
    });
  });
});
