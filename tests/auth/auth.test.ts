import { describe, it, expect, vi } from "vitest";
import { login, logout, requireRole } from "../../src/auth/auth";
import type { AuthUser } from "../../src/auth/permissions";
import type { NextFunction, Request, Response } from "express";

const requester: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
const inactiveAgent: AuthUser = { id: "user-it-agent-inactive", role: "it_agent", status: "inactive" };

describe("login", () => {
  it("returns the user when credentials verify", async () => {
    const verify = vi.fn(async () => requester);
    const user = await login({ identifier: "user-requester-a", password: "secret", verify });
    expect(user).toEqual(requester);
    expect(verify).toHaveBeenCalledWith("user-requester-a", "secret");
  });

  it("returns null when credentials do not verify", async () => {
    const verify = vi.fn(async () => null);
    const user = await login({ identifier: "user-requester-a", password: "wrong", verify });
    expect(user).toBeNull();
  });

  it("returns null when the account is inactive", async () => {
    const verify = vi.fn(async () => ({ ...requester, status: "inactive" }));
    const user = await login({ identifier: "user-requester-a", password: "secret", verify });
    expect(user).toBeNull();
  });
});

describe("logout", () => {
  it("accepts the current user without error", () => {
    expect(() => logout(requester)).not.toThrow();
  });
});

describe("requireRole", () => {
  it("allows a staff user when a staff role is required", () => {
    const handler = requireRole("it_agent");
    const req = { user: itAgent } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;
    handler(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });

  it("allows a user matching any of several required roles", () => {
    const handler = requireRole("it_agent", "admin");
    const req = { user: itAgent } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;
    handler(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("denies a requester when a staff role is required", () => {
    const handler = requireRole("it_agent");
    const req = { user: requester } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;
    handler(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalled();
  });

  it("denies an agent when a requester role is required", () => {
    const handler = requireRole("requester");
    const req = { user: itAgent } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;
    handler(req, res, next);
    expect(next).not.toHaveBeenCalled();
  });

  it("denies an inactive user even when their role is allowed", () => {
    const handler = requireRole("it_agent");
    const req = { user: inactiveAgent } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;
    handler(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalled();
  });

  it("denies a missing user", () => {
    const handler = requireRole("it_agent");
    const req = {} as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;
    handler(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
  });
});
