import { Router } from "express";
import type { Request, Response } from "express";
import { can, canCreateOnBehalf, isStaffRole, type TicketAccess } from "../../auth/permissions";
import { createMemorySessionStore, type SessionStore } from "../session";
import { requireSession } from "../middleware";
import { findTicketByNomor, findTickets, ticketFiltersFromQuery } from "../read";
import { createTicket } from "../../tickets/create";
import { validateTicketInput, type TicketInput } from "../../tickets/validation";
import { validateTransition, type TransitionContext } from "../../tickets/status";
import { buildQueue } from "../../tickets/search";
import { notify, type NotificationPayload, type TicketNotificationEvent } from "../../notifications/notifications";
import { recordActivity } from "../../domain/activity";
import { TICKET_STATUSES, type Ticket, type TicketStatus } from "../../domain/types";
import type { ApiAppDeps } from "../deps";

/**
 * Ticket REST routes (design doc §7.2/§7.3; PRD FR-003…FR-014).
 *
 * - `POST /api/tickets` — requester creates own ticket / staff creates on behalf of a requester.
 * - `GET /api/tickets` — search + queue ordering (staff office scope / requester own tickets).
 * - `GET /api/tickets/:id` — ticket detail with server-side authorization.
 * - `POST /api/tickets/:id/transitions` — status workflow transition (staff-only).
 */
export function createTicketRouter(deps: ApiAppDeps = {}): Router {
  const router = Router();
  const sessionStore: SessionStore = deps.sessionStore ?? createMemorySessionStore();

  function ticketAccessFrom(ticket: Ticket): TicketAccess {
    return {
      id: ticket.nomorTiket,
      nomorTiket: ticket.nomorTiket,
      requesterId: ticket.createdBy,
      assignedAgentId: ticket.penanggungJawab,
      status: ticket.status,
    };
  }

  async function handleListTickets(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (user === undefined) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }
    const filters = ticketFiltersFromQuery(req.query as unknown as Record<string, unknown>);
    if (user.role === "requester") {
      // Requesters only ever see their own tickets (AC-006 / AC-028).
      filters.requesterId = user.id;
    }
    if (deps.db === undefined) {
      res.status(500).json({ error: "Database belum dikonfigurasi." });
      return;
    }

    const tickets = await findTickets(deps.db, filters);
    const ordered =
      isStaffRole(user.role) ? await buildQueue(tickets) : [...tickets].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    res.status(200).json({ tickets: ordered });
  }

  async function handleCreateTicket(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (user === undefined) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }

    const body = (req.body ?? {}) as TicketInput & { requesterId?: string | null };
    const validation = validateTicketInput(body);
    if (!validation.valid) {
      res.status(422).json({ errors: validation.errors });
      return;
    }

    if (!can(user, "create")) {
      res.status(403).json({ error: "Anda tidak memiliki izin untuk membuat tiket." });
      return;
    }

    // Design doc §7.2 / PRD §4.4 (WAJIB): staff may create a ticket on behalf of a
    // requester; requester-created tickets always attribute the ticket to the
    // authenticated actor (server-derived, never client-supplied — AC-005).
    const requesterIdentity =
      user.role === "requester"
        ? user
        : await (deps.resolveRequester ? deps.resolveRequester(String(body.requesterId ?? "")) : null);
    if (!canCreateOnBehalf(user, requesterIdentity)) {
      res.status(403).json({ error: "Anda tidak memiliki izin untuk membuat tiket." });
      return;
    }

    if (deps.db === undefined) {
      res.status(500).json({ error: "Database belum dikonfigurasi." });
      return;
    }

    const ticket = await createTicket({
      db: deps.db,
      actor: user,
      requester: user.role === "requester" ? null : (requesterIdentity ?? null),
      title: body.title,
      description: body.description,
      category: body.category,
      impact: body.impact,
      urgency: body.urgency,
      priority: body.priority,
      location: body.location,
      assignee: body.assignee,
      tenggat: body.tenggat,
      designOutputType: body.designOutputType,
      designPurpose: body.designPurpose,
      designSizeFormat: body.designSizeFormat,
      designFinalText: body.designFinalText,
      designMaterials: body.designMaterials,
      designBriefStatus: body.designBriefStatus,
      designDraftVersion: body.designDraftVersion,
      notifyDeps: { ...(deps.notifyDeps ?? {}), emailSender: deps.emailSender },
    });

    res.status(201).json({ ticket });
  }

  async function handleGetTicket(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (user === undefined) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }
    if (deps.db === undefined) {
      res.status(500).json({ error: "Database belum dikonfigurasi." });
      return;
    }

    const ticket = await findTicketByNomor(deps.db, String(req.params.id));
    if (ticket === null) {
      res.status(404).json({ error: "Tiket tidak ditemukan." });
      return;
    }

    const access = ticketAccessFrom(ticket);
    if (!can(user, "read", access)) {
      res.status(403).json({ error: "Anda tidak memiliki izin untuk mengakses tiket ini." });
      return;
    }

    res.status(200).json({ ticket });
  }

  async function handleTransition(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (user === undefined) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }
    if (deps.db === undefined) {
      res.status(500).json({ error: "Database belum dikonfigurasi." });
      return;
    }

    const body = (req.body ?? {}) as { to?: string; context?: TransitionContext };
    const to = body.to;
    if (typeof to !== "string" || to.trim() === "") {
      res.status(400).json({ error: "Status tujuan wajib diisi." });
      return;
    }
    const targetStatus = to as TicketStatus;
    if (!(TICKET_STATUSES as readonly string[]).includes(to)) {
      res.status(400).json({ error: "Status tidak valid." });
      return;
    }

    const ticket = await findTicketByNomor(deps.db, String(req.params.id));
    if (ticket === null) {
      res.status(404).json({ error: "Tiket tidak ditemukan." });
      return;
    }

    const access = ticketAccessFrom(ticket);
    if (!can(user, "transition", access)) {
      res.status(403).json({ error: "Anda tidak memiliki izin untuk melakukan transisi status." });
      return;
    }

    const result = validateTransition(ticket, targetStatus, user, body.context ?? {});
    if (!result.allowed) {
      // Design doc §7.1: unallowed transitions are rejected without changing the ticket.
      res.status(409).json({ error: result.reason });
      return;
    }

    const context = body.context ?? {};
    const from = ticket.status;
    const contextReason =
      context.cancelReason ??
      context.reopenReason ??
      context.resolutionNote ??
      context.waitingReason ??
      context.solutionNote ??
      context.answer ??
      context.question ??
      context.assignee ??
      null;
    const now = deps.now ? deps.now() : new Date();

    await deps.db.withTransaction(async (tx) => {
      if (targetStatus === "Ditugaskan") {
        const assignee = context.assignee ?? ticket.penanggungJawab ?? null;
        await tx.query(
          `UPDATE tiket SET status = $2, penanggung_jawab = $3, first_assigned_at = COALESCE($4, first_assigned_at), updated_at = $5 WHERE nomor_tiket = $1`,
          [ticket.nomorTiket, targetStatus, assignee, now, now],
        );
      } else {
        await tx.query(`UPDATE tiket SET status = $2, updated_at = $3 WHERE nomor_tiket = $1`, [
          ticket.nomorTiket,
          targetStatus,
          now,
        ]);
      }
      await recordActivity({
        db: tx,
        ticketId: ticket.nomorTiket,
        actor: user.id,
        type: "status_change",
        before: { status: from },
        after: { status: targetStatus },
        reason: contextReason ?? undefined,
      });
    });

    const updatedTicket = buildUpdatedTicket(ticket, from, targetStatus, context, now);

    const event = resolveNotificationEvent(targetStatus);
    const payload: NotificationPayload = {
      actorId: user.id,
      from,
      to: targetStatus,
      reason: contextReason,
      assignee: updatedTicket.penanggungJawab ?? context.assignee ?? null,
    };
    await notify(updatedTicket, event, payload, { ...(deps.notifyDeps ?? {}), emailSender: deps.emailSender });

    res.status(200).json({ ticket: updatedTicket });
  }

  router.get("/", requireSession(sessionStore), handleListTickets);
  router.post("/", requireSession(sessionStore), handleCreateTicket);
  router.get("/:id", requireSession(sessionStore), handleGetTicket);
  router.post("/:id/transitions", requireSession(sessionStore), handleTransition);

  return router;
}

function buildUpdatedTicket(
  ticket: Ticket,
  from: Ticket["status"],
  to: TicketStatus,
  context: TransitionContext,
  now: Date,
): Ticket {
  const updated: Ticket = { ...ticket, status: to, updatedAt: now };
  if (to === "Ditugaskan") {
    updated.penanggungJawab = context.assignee ?? ticket.penanggungJawab ?? null;
    updated.firstAssignedAt = ticket.firstAssignedAt ?? now;
  }
  if (to === "Selesai") {
    updated.resolvedAt = now;
  }
  if (to === "Ditutup") {
    updated.closedAt = now;
    updated.resolvedAt = ticket.resolvedAt ?? now;
  }
  if ((from === "Selesai" || from === "Ditutup") && to === "Sedang dikerjakan") {
    // Reopen (design doc §7.1 / AC-019): reactivation clears the resolved/closed
    // markers while the activity/audit history is preserved.
    updated.resolvedAt = null;
    updated.closedAt = null;
  }
  return updated;
}

function resolveNotificationEvent(to: TicketStatus): TicketNotificationEvent {
  switch (to) {
    case "Selesai":
      return "resolved";
    case "Ditutup":
      return "closed";
    case "Dibatalkan":
      return "cancelled";
    case "Ditugaskan":
      return "assignment";
    default:
      return "status_change";
  }
}
