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

function makeTicketAccess(requesterId: string, assignedAgentId: string | null = null): TicketAccess {
  return { requesterId, assignedAgentId };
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
  });

  describe("addComment", () => {
    it("rejects a requester adding an internal note", async () => {
      const { db, query } = stubDb();
      await expect(
        addComment({
          db,
          ticketId: "IT-2026-00001",
          author: requesterA,
          visibility: "internal",
          body: "Catatan internal: cek driver printer",
          ticket: makeTicketAccess(requesterA.id),
        }),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("allows staff to add an internal note", async () => {
      const { db, query } = stubDb();
      const comment: Comment = await addComment({
        db,
        ticketId: "IT-2026-00001",
        author: itAgent,
        visibility: "internal",
        body: "Catatan internal: cek driver printer",
        attachmentIds: [],
        ticket: makeTicketAccess(requesterA.id),
      });

      expect(comment.visibility).toBe("internal");
      expect(comment.body).toBe("Catatan internal: cek driver printer");
      expect(comment.ticketId).toBe("IT-2026-00001");
      expect(comment.authorId).toBe(itAgent.id);
      expect(comment.attachmentIds).toEqual([]);
      expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO komentar"), expect.anything());
    });

    it("allows requester to add a public comment on own ticket", async () => {
      const { db } = stubDb();
      const comment = await addComment({
        db,
        ticketId: "IT-2026-00001",
        author: requesterA,
        visibility: "public",
        body: "Ini komentar publik dari pengaju",
        ticket: makeTicketAccess(requesterA.id),
      });

      expect(comment.visibility).toBe("public");
      expect(comment.authorId).toBe(requesterA.id);
    });

    it("rejects requester adding comment on another requester ticket", async () => {
      const { db } = stubDb();
      await expect(
        addComment({
          db,
          ticketId: "IT-2026-00001",
          author: requesterA,
          visibility: "public",
          body: "Umpama bantuan tambahan",
          ticket: makeTicketAccess(requesterB.id),
        }),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("rejects inactive agent adding internal note", async () => {
      const { db } = stubDb();
      await expect(
        addComment({
          db,
          ticketId: "IT-2026-00001",
          author: inactiveAgent,
          visibility: "internal",
          body: "Catatan internal",
          ticket: makeTicketAccess(requesterA.id),
        }),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });

    it("rejects comment with empty body", async () => {
      const { db } = stubDb();
      await expect(
        addComment({
          db,
          ticketId: "IT-2026-00001",
          author: itAgent,
          visibility: "public",
          body: "   ",
          ticket: makeTicketAccess(requesterA.id),
        }),
      ).rejects.toThrow();
      expect(db.query).not.toHaveBeenCalled();
    });
  });
});
