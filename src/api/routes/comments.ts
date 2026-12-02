import { Router } from "express";
import type { Request, Response } from "express";
import { addComment, canWriteComment, COMMENT_VISIBILITIES, type CommentVisibility } from "../../comments/comments";
import { requireSession } from "../middleware";
import { createMemorySessionStore, type SessionStore } from "../session";
import { findTicketByNomor, findVisibleComments } from "../read";
import { notify } from "../../notifications/notifications";
import type { ApiAppDeps } from "../deps";
import type { TicketAccess } from "../../auth/permissions";

/**
 * Comment REST routes (design doc §7.2/§7.3; PRD FR-004, FR-017).
 *
 * - `GET /api/tickets/:ticketId/comments` — visible comments (public + staff-only internal notes).
 * - `POST /api/tickets/:ticketId/comments` — public comment or internal note (staff-only for internal).
 */
export function createCommentRouter(deps: ApiAppDeps = {}): Router {
  const router = Router();
  const sessionStore: SessionStore = deps.sessionStore ?? createMemorySessionStore();

  async function handleListComments(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (user === undefined) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }
    if (deps.db === undefined) {
      res.status(500).json({ error: "Database belum dikonfigurasi." });
      return;
    }

    const ticket = await findTicketByNomor(deps.db, String(req.params.ticketId));
    if (ticket === null) {
      res.status(404).json({ error: "Tiket tidak ditemukan." });
      return;
    }

    const access: TicketAccess = {
      requesterId: ticket.createdBy,
      assignedAgentId: ticket.penanggungJawab,
      status: ticket.status,
    };
    const comments = await findVisibleComments(deps.db, ticket.nomorTiket, user, access);
    res.status(200).json({ comments });
  }

  async function handleAddComment(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (user === undefined) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }
    if (deps.db === undefined) {
      res.status(500).json({ error: "Database belum dikonfigurasi." });
      return;
    }

    const body = (req.body ?? {}) as { visibility?: string; body?: string; attachmentIds?: string[] };
    const visibility: CommentVisibility = COMMENT_VISIBILITIES.includes(body.visibility as CommentVisibility)
      ? (body.visibility as CommentVisibility)
      : "public";
    const content = typeof body.body === "string" ? body.body : "";
    const attachmentIds = Array.isArray(body.attachmentIds) ? body.attachmentIds.map((id) => String(id)) : [];

    const ticket = await findTicketByNomor(deps.db, String(req.params.ticketId));
    if (ticket === null) {
      res.status(404).json({ error: "Tiket tidak ditemukan." });
      return;
    }

    const access: TicketAccess = {
      requesterId: ticket.createdBy,
      assignedAgentId: ticket.penanggungJawab,
      status: ticket.status,
    };
    if (!canWriteComment(user, visibility, access)) {
      res.status(403).json({ error: "Anda tidak memiliki izin untuk menambahkan komentar pada tiket ini." });
      return;
    }
    if (content.trim().length === 0) {
      res.status(422).json({ errors: { body: "Isi komentar wajib diisi." } });
      return;
    }

    const comment = await addComment(ticket.nomorTiket, user, visibility, content, attachmentIds, deps.db, access);

    if (visibility === "public") {
      // Internal notes never notify (design doc §7.2 / NFR-002 / AC-008).
      await notify(ticket, "public_comment", { actorId: user.id, body: comment.body }, {
        ...(deps.notifyDeps ?? {}),
        emailSender: deps.emailSender,
      });
    }

    res.status(201).json({ comment });
  }

  router.get("/:ticketId/comments", requireSession(sessionStore), handleListComments);
  router.post("/:ticketId/comments", requireSession(sessionStore), handleAddComment);

  return router;
}
