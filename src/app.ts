import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { createApiRouter } from "./api";
import type { ApiAppDeps } from "./api";

/**
 * Directory holding the static frontend assets (src/web in dev via tsx, dist/web
 * after the production build copies src/web → dist/web).
 */
const webDir = path.resolve(__dirname, "web");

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

  // Serve the minimal frontend shell (src/web/index.html) at `/`; the API stays under /api.
  app.use(express.static(webDir));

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
