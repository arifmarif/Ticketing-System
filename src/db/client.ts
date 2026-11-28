/**
 * Minimal database client interface.
 *
 * Task 2 delivers this interface shaped by what the domain modules need
 * (a single query method). The real PostgreSQL pool client factory is
 * deferred to a later task (ticket creation / persistence wiring).
 */
export interface QueryResult {
  rows: Record<string, unknown>[];
}

export interface DbClient {
  query: (text: string, values?: unknown[]) => Promise<QueryResult>;
}
