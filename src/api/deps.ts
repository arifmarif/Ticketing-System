import type { AuthUser } from "../auth/permissions";
import type { TransactionalDbClient } from "../db/client";
import type { EmailSender, NotifyDeps } from "../notifications/notifications";
import type { SessionStore } from "./session";

/**
 * Injectable dependencies for the REST API layer (`src/api`).
 *
 * The API layer wires the existing domain modules (auth, tickets, comments,
 * attachments, notifications) into Express routes. Production wiring (real user
 * directory, database pool, SMTP sender, session store) plugs in through these
 * dependencies; tests inject stubs.
 */
export interface ApiAppDeps {
  /** Persistence client (transactional capability required by create/transition flows). */
  db?: TransactionalDbClient;
  /** Credential verifier used by `POST /api/auth/login` (user directory wiring pending). */
  verifyLogin?: (identifier: string, password: string) => Promise<AuthUser | null>;
  /** User directory lookup used when IT staff create tickets on behalf of a requester. */
  resolveRequester?: (requesterId: string) => Promise<AuthUser | null>;
  /** Email notification sender (design decision #3; SMTP wiring deferred). */
  emailSender?: EmailSender;
  /** Notification fan-out collaborators (recipients / ops inbox override). */
  notifyDeps?: NotifyDeps;
  /** Clock override for deterministic office-time handling (NFR-008). */
  now?: () => Date;
  /** Session store used by the auth middleware (session store wiring deferred). */
  sessionStore?: SessionStore;
}
