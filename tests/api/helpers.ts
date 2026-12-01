import { vi } from "vitest";
import { createServer, type Server } from "node:http";
import { createApp } from "../../src/app";
import type { ApiAppDeps } from "../../src/api";
import type { AuthUser } from "../../src/auth/permissions";
import type { DbClient, TransactionalDbClient } from "../../src/db/client";
import type { EmailSender } from "../../src/notifications/notifications";
import { createMemorySessionStore, type SessionStore } from "../../src/api/session";

export const requester: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
export const requesterB: AuthUser = { id: "user-requester-b", role: "requester", status: "active" };
export const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
export const admin: AuthUser = { id: "user-admin", role: "admin", status: "active" };

export const REQUESTER_PASSWORD = "secret";
export const AGENT_PASSWORD = "secret";
export const ADMIN_PASSWORD = "secret";

export function makeVerifyLogin() {
  return vi.fn(async (identifier: string, password: string): Promise<AuthUser | null> => {
    if (identifier === requester.id && password === REQUESTER_PASSWORD) return requester;
    if (identifier === requesterB.id && password === REQUESTER_PASSWORD) return requesterB;
    if (identifier === itAgent.id && password === AGENT_PASSWORD) return itAgent;
    if (identifier === admin.id && password === ADMIN_PASSWORD) return admin;
    if (identifier === "user-it-agent-inactive" && password === AGENT_PASSWORD) {
      return { ...itAgent, status: "inactive" };
    }
    return null;
  });
}

export function makeResolveRequester() {
  return vi.fn(async (requesterId: string): Promise<AuthUser | null> => {
    if (requesterId === requester.id || requesterId === requesterB.id) {
      return requesterId === requester.id ? requester : requesterB;
    }
    return null;
  });
}

export function stubDb(tickets: Array<Record<string, unknown>> = []) {
  const query = vi.fn(async (text: string, values?: unknown[]) => {
    const sql = String(text);
    if (sql.includes("FROM tiket")) {
      const nomorTiket = values?.[0];
      const rows =
        nomorTiket === undefined
          ? tickets
          : tickets.filter((ticket) => String(ticket.nomor_tiket) === String(nomorTiket));
      return { rows };
    }
    if (sql.includes("FROM komentar")) {
      return { rows: [] };
    }
    if (sql.includes("FROM lampiran")) {
      return { rows: [] };
    }
    if (sql.includes("SELECT COUNT(*) AS count")) {
      return { rows: [{ count: 0 }] };
    }
    return { rows: [] };
  });
  const client = { query } as unknown as TransactionalDbClient;
  client.withTransaction = vi.fn(
    async <T>(fn: (tx: DbClient) => Promise<T>): Promise<T> => fn(client),
  ) as unknown as TransactionalDbClient["withTransaction"];
  return { db: client, query };
}

export function stubEmailSender(delivery: { delivered: boolean; error?: string | null } = { delivered: true }) {
  const sendEmail = vi.fn(async () => delivery);
  const sender = { sendEmail } as unknown as EmailSender;
  return { sender, sendEmail };
}

export async function startApiApp(deps: ApiAppDeps = {}) {
  const app = createApp(deps);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const context = {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    deps,
  };
  return context;
}

export async function stopApiApp(server: Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

export interface ApiCallResult {
  status: number;
  body: unknown;
}

export async function apiCall(
  baseUrl: string,
  method: string,
  path: string,
  options: { token?: string | null; body?: unknown } = {},
): Promise<ApiCallResult> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let json: unknown = null;
  if (text.length > 0) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: response.status, body: json };
}

export async function loginToken(ctx: { baseUrl: string }, identifier: string, password = REQUESTER_PASSWORD): Promise<string> {
  const result = await apiCall(ctx.baseUrl, "POST", "/api/auth/login", { body: { identifier, password } });
  const token = (result.body as { token?: string } | null)?.token;
  if (typeof token !== "string") {
    throw new Error(`login failed: ${JSON.stringify(result.body)}`);
  }
  return token;
}

export interface ApiAppContext {
  server: Server;
  baseUrl: string;
  deps: ApiAppDeps;
  db: ReturnType<typeof stubDb>["db"];
  query: ReturnType<typeof stubDb>["query"];
  sendEmail: ReturnType<typeof stubEmailSender>["sendEmail"];
  tickets: Array<Record<string, unknown>>;
}

/**
 * Boots the Express app through `createApp` with ticket/notification stubs wired,
 * ready for end-to-end API flow tests through real HTTP.
 */
export async function setupApiApp(
  overrides: Partial<ApiAppDeps> & { tickets?: Array<Record<string, unknown>> } = {},
): Promise<ApiAppContext> {
  const ticketList = overrides.tickets ?? [];
  const stub = stubDb(ticketList);
  const email = stubEmailSender();
  const db = overrides.db ?? stub.db;
  const context = await startApiApp({
    db,
    verifyLogin: overrides.verifyLogin ?? makeVerifyLogin(),
    resolveRequester: overrides.resolveRequester ?? makeResolveRequester(),
    emailSender: email.sender,
    notifyDeps: { emailSender: email.sender },
    now: overrides.now,
    sessionStore: overrides.sessionStore ?? createMemorySessionStore(),
  });

  return { ...context, db, query: db === stub.db ? stub.query : db.query, sendEmail: email.sendEmail, tickets: ticketList };
}
