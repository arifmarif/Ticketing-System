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

/**
 * Transactional database capability (design doc §7.3 constraints / NFR-003):
 * runs a unit of work inside a single database transaction and rolls back on
 * error. Required by flows that must stay consistent end-to-end (e.g. ticket
 * creation writes the ticket row and the initial activity in one transaction
 * so a failure never leaves a partial ticket behind).
 */
export interface TransactionalDbClient extends DbClient {
  withTransaction: <T>(fn: (tx: DbClient) => Promise<T>) => Promise<T>;
}
