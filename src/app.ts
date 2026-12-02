import express, { type NextFunction, type Request, type Response } from "express";
import { createApiRouter } from "./api";
import type { ApiAppDeps } from "./api";

/**
 * Creates the Express app for the ticketing API (src/index.ts boots it via createApp).
 *
 * Dependency-injected via `ApiAppDeps` so tests and local runtime wiring can plug in
 * the database client, credential verifier, session store, notification sender, etc.
 */
export function createApp(deps: ApiAppDeps = {}) {
  const app = express();
  app.use(express.json());
  app.use("/api", createApiRouter(deps));

  app.get("/", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok", service: "Sistem Ticketing IT Support" });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Endpoint tidak ditemukan." });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const statusValue = (err as Error & { status?: unknown }).status;
    const status = typeof statusValue === "number" ? statusValue : 500;
    if (status >= 500) {
      console.error("[api] unhandled error:", err);
    }
    res.status(status).json({
      error: status >= 500 ? "Terjadi kesalahan pada server. Silakan coba lagi." : "Permintaan tidak valid.",
    });
  });

  return app;
}
