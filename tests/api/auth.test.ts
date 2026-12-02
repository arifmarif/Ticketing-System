import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { setupApiApp, stopApiApp, apiCall, type ApiAppContext } from "./helpers";
import type { AuthUser } from "../../src/auth/permissions";

describe("api auth", () => {
  let ctx: ApiAppContext;

  beforeAll(async () => {
    ctx = await setupApiApp({
      verifyLogin: vi.fn(async (identifier: string, password: string): Promise<AuthUser | null> => {
        if (identifier === "user-requester-a" && password === "requester-secret") {
          return { id: "user-requester-a", role: "requester", status: "active" };
        }
        if (identifier === "user-it-agent" && password === "agent-secret") {
          return { id: "user-it-agent", role: "it_agent", status: "active" };
        }
        if (identifier === "user-admin" && password === "admin-secret") {
          return { id: "user-admin", role: "admin", status: "active" };
        }
        if (identifier === "user-it-agent-inactive" && password === "agent-secret") {
          return { id: "user-it-agent", role: "it_agent", status: "inactive" };
        }
        return null;
      }),
      resolveRequester: vi.fn(async (requesterId: string) => {
        if (requesterId === "user-requester-a") {
          return { id: "user-requester-a", role: "requester", status: "active" };
        }
        return null;
      }),
    });
  });

  afterAll(async () => {
    await stopApiApp(ctx.server);
  });

  it("rejects unauthenticated ticket access with 401", async () => {
    const result = await apiCall(ctx.baseUrl, "GET", "/api/tickets");
    expect(result.status).toBe(401);
  });

  it("rejects unauthenticated ticket detail access with 401", async () => {
    const result = await apiCall(ctx.baseUrl, "GET", "/api/tickets/IT-2026-00001");
    expect(result.status).toBe(401);
  });

  it("logs in an active requester and issues a bearer token", async () => {
    const result = await apiCall(ctx.baseUrl, "POST", "/api/auth/login", {
      body: { identifier: "user-requester-a", password: "requester-secret" },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      user: { id: "user-requester-a", role: "requester", status: "active" },
    });
    const token = (result.body as { token?: string }).token;
    expect(typeof token).toBe("string");

    const tickets = await apiCall(ctx.baseUrl, "GET", "/api/tickets", { token });
    expect(tickets.status).toBe(200);
  });

  it("rejects login with a wrong password", async () => {
    const result = await apiCall(ctx.baseUrl, "POST", "/api/auth/login", {
      body: { identifier: "user-requester-a", password: "wrong" },
    });
    expect(result.status).toBe(401);
  });

  it("rejects login when the credentials are missing", async () => {
    const result = await apiCall(ctx.baseUrl, "POST", "/api/auth/login", { body: {} });
    expect(result.status).toBe(400);
  });

  it("rejects login for an inactive account (AC-010)", async () => {
    const result = await apiCall(ctx.baseUrl, "POST", "/api/auth/login", {
      body: { identifier: "user-it-agent-inactive", password: "agent-secret" },
    });
    expect(result.status).toBe(401);
  });

  it("logs out and invalidates the bearer token", async () => {
    const login = await apiCall(ctx.baseUrl, "POST", "/api/auth/login", {
      body: { identifier: "user-requester-a", password: "requester-secret" },
    });
    const token = (login.body as { token: string }).token;
    const logout = await apiCall(ctx.baseUrl, "POST", "/api/auth/logout", { token });
    expect(logout.status).toBe(204);

    const afterLogout = await apiCall(ctx.baseUrl, "GET", "/api/tickets", { token });
    expect(afterLogout.status).toBe(401);
  });
});
