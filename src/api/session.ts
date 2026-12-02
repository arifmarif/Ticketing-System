import { randomBytes } from "crypto";
import type { AuthUser } from "../auth/permissions";

/**
 * A resolved authenticated session (design doc §7.2: internal accounts; PRD §11).
 */
export interface SessionRecord {
  token: string;
  user: AuthUser;
  createdAt: Date;
}

/**
 * Session store port used by the API auth middleware.
 *
 * The session store implementation wiring is deferred to the auth/session
 * integration task; the hook point used by the REST API layer lives here.
 */
export interface SessionStore {
  create(user: AuthUser): SessionRecord;
  get(token: string): SessionRecord | null;
  destroy(token: string): void;
}

/**
 * Minimal in-memory session store used by the API layer until a shared session
 * store (or token store backed by the user directory) is wired.
 */
export function createMemorySessionStore(): SessionStore {
  const sessions = new Map<string, SessionRecord>();

  return {
    create(user) {
      const token = `tok_${randomBytes(24).toString("hex")}`;
      const record: SessionRecord = { token, user: { ...user }, createdAt: new Date() };
      sessions.set(token, record);
      return { ...record, user: { ...record.user } };
    },
    get(token) {
      const record = sessions.get(token);
      if (record === undefined) {
        return null;
      }
      return { token: record.token, user: { ...record.user }, createdAt: record.createdAt };
    },
    destroy(token) {
      sessions.delete(token);
    },
  };
}
