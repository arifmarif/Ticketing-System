import { Router } from "express";
import type { Request, Response } from "express";
import {
  canWriteAttachment,
  getAttachment,
  storeAttachment,
  validateUpload,
  type AttachmentFile,
  type AttachmentVisibility,
} from "../../attachments/attachments";
import { requireSession } from "../middleware";
import { createMemorySessionStore, type SessionStore } from "../session";
import { findTicketByNomor } from "../read";
import type { ApiAppDeps } from "../deps";
import type { TicketAccess } from "../../auth/permissions";

/**
 * Attachment REST routes (design doc §7.3; design decision #4, PRD NFR-003/NFR-007).
 *
 * - `POST /api/tickets/:ticketId/attachments` — store an allowlisted, size-bounded private attachment.
 * - `GET /api/tickets/:ticketId/attachments/:aid` — permission-checked private attachment retrieval.
 */
export function createAttachmentRouter(deps: ApiAppDeps = {}): Router {
  const router = Router();
  const sessionStore: SessionStore = deps.sessionStore ?? createMemorySessionStore();

  async function handleStoreAttachment(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (user === undefined) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }
    if (deps.db === undefined) {
      res.status(500).json({ error: "Database belum dikonfigurasi." });
      return;
    }

    const body = (req.body ?? {}) as { fileName?: string; mimeType?: string; size?: number; visibility?: string };
    const visibility: AttachmentVisibility =
      body.visibility === "internal" || body.visibility === "public" ? body.visibility : "public";
    const file: AttachmentFile = {
      fileName: typeof body.fileName === "string" ? body.fileName : "",
      mimeType: typeof body.mimeType === "string" ? body.mimeType : "",
      size: typeof body.size === "number" ? body.size : Number(body.size ?? 0),
    };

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
    const validation = validateUpload(file);
    if (!validation.valid) {
      res.status(422).json({ errors: validation.errors });
      return;
    }
    if (!canWriteAttachment(user, visibility, access)) {
      res.status(403).json({ error: "Anda tidak memiliki izin untuk mengunggah lampiran pada tiket ini." });
      return;
    }

    const attachment = await storeAttachment(ticket.nomorTiket, file, user, visibility, deps.db, access);
    res.status(201).json({ attachment });
  }

  async function handleGetAttachment(req: Request, res: Response): Promise<void> {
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
    const attachment = await getAttachment(ticket.nomorTiket, String(req.params.aid), user, deps.db, access);
    if (attachment === null) {
      res.status(404).json({ error: "Lampiran tidak ditemukan." });
      return;
    }
    res.status(200).json({ attachment });
  }

  router.post("/:ticketId/attachments", requireSession(sessionStore), handleStoreAttachment);
  router.get("/:ticketId/attachments/:aid", requireSession(sessionStore), handleGetAttachment);

  return router;
}
