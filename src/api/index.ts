import { Router } from "express";
import { createAuthRouter } from "./routes/auth";
import { createTicketRouter } from "./routes/tickets";
import { createCommentRouter } from "./routes/comments";
import { createAttachmentRouter } from "./routes/attachments";
import { createMemorySessionStore, type SessionStore } from "./session";
import type { ApiAppDeps } from "./deps";

export type { ApiAppDeps } from "./deps";

/**
 * Creates the API router mounting all domain routes under `/api`:
 * - `/api/auth/*` — login/logout
 * - `/api/tickets`, `/api/tickets/:id`, `/api/tickets/:id/transitions`, `/api/tickets/:id` (update/assign)
 * - `/api/tickets/:ticketId/comments`
 * - `/api/tickets/:ticketId/attachments`
 */
export function createApiRouter(deps: ApiAppDeps = {}): Router {
  const router = Router();
  const sessionStore: SessionStore = deps.sessionStore ?? createMemorySessionStore();

  const withSession = { ...deps, sessionStore };
  router.use("/auth", createAuthRouter(withSession));
  router.use("/tickets", createTicketRouter(withSession));
  router.use("/tickets", createCommentRouter(withSession));
  router.use("/tickets", createAttachmentRouter(withSession));

  return router;
}
