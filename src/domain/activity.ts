import type { ActivityInput } from "./types";

/**
 * Records an activity/audit row for a ticket change.
 * Persists before/after values (JSONB) and reason, with server time (created_at).
 */
export async function recordActivity(input: ActivityInput): Promise<void> {
  const { db, ticketId, actor, type, before, after, reason } = input;
  await db.query(
    `INSERT INTO aktivitas (ticket_id, actor, type, "before", "after", reason, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())`,
    [ticketId, actor, type, before ?? null, after ?? null, reason ?? null]
  );
}
