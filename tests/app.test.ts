import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createApp } from "../src/app";
import { startApiApp, stopApiApp, type ApiAppContext } from "./api/helpers";

describe("app", () => {
  it("creates an express app", () => {
    const app = createApp();
    expect(app).toBeDefined();
  });

  describe("frontend + api wiring", () => {
    let ctx: ApiAppContext;

    beforeAll(async () => {
      ctx = await startApiApp();
    });

    afterAll(async () => {
      await stopApiApp(ctx.server);
    });

    it("serves the frontend HTML shell instead of the JSON health response", async () => {
      const response = await fetch(`${ctx.baseUrl}/`);
      const text = await response.text();

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(text).toContain("Sistem Ticketing IT Support");
      expect(text).toContain("/api/tickets");
    });

    it("still returns the auth error JSON for unauthenticated API calls", async () => {
      const response = await fetch(`${ctx.baseUrl}/api/tickets`);
      const text = await response.text();

      expect(response.status).toBe(401);
      expect(text).toContain("Sesi tidak valid");
    });
  });
});
