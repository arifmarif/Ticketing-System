import { describe, it, expect, vi } from "vitest";
import { addComment, canReadComment, canWriteComment, type Comment } from "../../src/comments/comments";
import { type AuthUser, type TicketAccess } from "../../src/auth/permissions";
import type { DbClient, TransactionalDbClient } from "../../src/db/client";

const requesterA: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const requesterB: AuthUser = { id: "user-requester-b", role: "requester", status: "active" };
const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
const admin: AuthUser = { id: "user-admin", role: "admin", status: "active" };
const inactiveRequester: AuthUser = { id: "user-requester-a", role: "requester", status: "inactive" };
const inactiveAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "inactive" };

function makeTicketAccess(requesterId: string, assignedAgentId: string | null = null, status?: TicketAccess["status"]): TicketAccess {
  return { requesterId, assignedAgentId, status };
}

function stubDb() {
  const query = vi.fn(async (_text: string, _values?: unknown[]) => ({ rows: [] }));
  const client = { query } as unknown as TransactionalDbClient;
  client.withTransaction = vi.fn(
    async <T>(fn: (tx: DbClient) => Promise<T>): Promise<T> => fn(client),
  ) as unknown as TransactionalDbClient["withTransaction"];
  return { db: client, query };
}

describe("comments and internal notes visibility", () => {
  describe("canReadComment", () => {
    it("requester cannot read internal note", () => {
      expect(canReadComment(requesterA, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    });

    it("it_agent can read internal note", () => {
      expect(canReadComment(itAgent, "internal", makeTicketAccess(requesterA.id))).toBe(true);
    });

    it("admin can read internal note", () => {
      expect(canReadComment(admin, "internal", makeTicketAccess(requesterA.id))).toBe(true);
    });

    it("requester cannot read internal note even when ticket is assigned to staff", () => {
      expect(canReadComment(requesterA, "internal", makeTicketAccess(requesterA.id, itAgent.id))).toBe(false);
    });

    it("requester can read public comments on own ticket", () => {
      expect(canReadComment(requesterA, "public", makeTicketAccess(requesterA.id))).toBe(true);
    });

    it("requester cannot read public comments on another requester ticket", () => {
      expect(canReadComment(requesterA, "public", makeTicketAccess(requesterB.id))).toBe(false);
    });

    it("staff can read public comments on any ticket in scope", () => {
      expect(canReadComment(itAgent, "public", makeTicketAccess(requesterB.id))).toBe(true);
    });

    it("inactive users cannot read comments", () => {
      expect(canReadComment(inactiveRequester, "public", makeTicketAccess(requesterA.id))).toBe(false);
      expect(canReadComment(inactiveAgent, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    });
  });

  describe("canWriteComment", () => {
    it("staff can write public comments and internal notes", () => {
      expect(canWriteComment(itAgent, "public", makeTicketAccess(requesterA.id))).toBe(true);
      expect(canWriteComment(itAgent, "internal", makeTicketAccess(requesterA.id))).toBe(true);
    });

    it("admin can write internal notes", () => {
      expect(canWriteComment(admin, "internal", makeTicketAccess(requesterA.id))).toBe(true);
    });

    it("requester can write public comment on own ticket but not on another requester ticket", () => {
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterA.id))).toBe(true);
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterB.id))).toBe(false);
    });

    it("requester cannot write internal notes", () => {
      expect(canWriteComment(requesterA, "internal", makeTicketAccess(requesterA.id))).toBe(false);
    });

    it("inactive users cannot write comments", () => {
      expect(canWriteComment(inactiveAgent, "internal", makeTicketAccess(requesterA.id))).toBe(false);
      expect(canWriteComment(inactiveRequester, "public", makeTicketAccess(requesterA.id))).toBe(false);
    });

    it("staff can write comments on an active ticket but not on a terminal ticket (design §7.1 / PRD §8.5: write-after-close blocked)", () => {
      expect(canWriteComment(itAgent, "public", makeTicketAccess(requesterA.id, null, "Baru"))).toBe(true);
      expect(canWriteComment(itAgent, "public", makeTicketAccess(requesterA.id, null, "Sedang dikerjakan"))).toBe(true);
      expect(canWriteComment(itAgent, "internal", makeTicketAccess(requesterA.id, null, "Dalam triage"))).toBe(true);
      expect(canWriteComment(admin, "public", makeTicketAccess(requesterB.id, null, "Baru"))).toBe(true);
      expect(canWriteComment(itAgent, "public", makeTicketAccess(requesterA.id, null, "Ditutup"))).toBe(false);
      expect(canWriteComment(itAgent, "internal", makeTicketAccess(requesterA.id, null, "Selesai"))).toBe(false);
      expect(canWriteComment(itAgent, "public", makeTicketAccess(requesterA.id, null, "Dibatalkan"))).toBe(false);
      expect(canWriteComment(admin, "internal", makeTicketAccess(requesterB.id, null, "Dibatalkan"))).toBe(false);
    });

    it("requester can write a public comment on own still-active ticket but not on own terminal ticket (design §7.1 / PRD §8.5: write-after-close blocked)", () => {
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Baru"))).toBe(true);
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Sedang dikerjakan"))).toBe(true);
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Menunggu informasi pengguna"))).toBe(true);
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Ditutup"))).toBe(false);
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Dibatalkan"))).toBe(false);
      expect(canWriteComment(requesterA, "public", makeTicketAccess(requesterA.id, null, "Selesai"))).toBe(false);
    });
  });

  describe("addComment", () => {
    it("rejects a requester adding an internal note", async () => {
      const { db, query } = stubDb();
      await expect(
        addComment("IT-2026-00001", requesterA, "internal", "Catatan internal: cek driver printer", [], db, makeTicketAccess(requesterA.id)),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("allows staff to add an internal note", async () => {
      const { db, query } = stubDb();
      const comment: Comment = await addComment("IT-2026-00001", itAgent, "internal", "Catatan internal: cek driver printer", [], db, makeTicketAccess(requesterA.id));

      expect(comment.visibility).toBe("internal");
      expect(comment.body).toBe("Catatan internal: cek driver printer");
      expect(comment.ticketId).toBe("IT-2026-00001");
      expect(comment.authorId).toBe(itAgent.id);
      expect(comment.attachmentIds).toEqual([]);
      expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO komentar"), expect.anything());
    });

    it("allows requester to add a public comment on own ticket", async () => {
      const { db } = stubDb();
      const comment = await addComment("IT-2026-00001", requesterA, "public", "Ini komentar publik dari pengaju", [], db, makeTicketAccess(requesterA.id));

      expect(comment.visibility).toBe("public");
      expect(comment.authorId).toBe(requesterA.id);
    });

    it("rejects requester adding comment on another requester ticket", async () => {
      const { db } = stubDb();
      await expect(
        addComment("IT-2026-00001", requesterA, "public", "Umpama bantuan tambahan", [], db, makeTicketAccess(requesterB.id)),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("rejects inactive agent adding internal note", async () => {
      const { db } = stubDb();
      await expect(
        addComment("IT-2026-00001", inactiveAgent, "internal", "Catatan internal", [], db, makeTicketAccess(requesterA.id)),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("rejects a staff adding a comment on a terminal ticket without persisting anything (design §7.1 / PRD §8.5: write-after-close blocked)", async () => {
      const { db } = stubDb();
      await expect(
        addComment("IT-2026-00001", itAgent, "public", "Catatan setelah penutupan tiket", [], db, makeTicketAccess(requesterA.id, null, "Ditutup")),
      ).rejects.toThrow();
      await expect(
        addComment("IT-2026-00001", itAgent, "internal", "Catatan internal setelah penutupan tiket", [], db, makeTicketAccess(requesterA.id, null, "Dibatalkan")),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("rejects a requester adding a public comment on their own terminal ticket without persisting anything (design §7.1 / PRD §8.5: write-after-close blocked)", async () => {
      const { db } = stubDb();
      await expect(
        addComment("IT-2026-00001", requesterA, "public", "Ini komentar publik dari pengaju", [], db, makeTicketAccess(requesterA.id, null, "Selesai")),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("rejects comment with empty body", async () => {
      const { db } = stubDb();
      await expect(
        addComment("IT-2026-00001", itAgent, "public", "   ", [], db, makeTicketAccess(requesterA.id)),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });
  });
});
