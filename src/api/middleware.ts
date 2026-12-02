import type { Request, RequestHandler } from "express";
import type { SessionStore } from "./session";

/**
 * Extracts the bearer token from the `Authorization` header
 * (`Authorization: Bearer <token>`).
 */
export function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== "string") {
    return "";
  }
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match === null ? "" : match[1].trim();
}

/**
 * Express middleware factory: resolves the active session user from the bearer
 * token via the injected session store and attaches it to `req.user`
 * (auth module contract). Requests without a valid session receive 401.
 */
export function requireSession(store: SessionStore): RequestHandler {
  return (req, res, next) => {
    const token = extractBearerToken(req);
    const session = token === "" ? null : store.get(token);
    if (session === null) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
      return;
    }
    req.user = session.user;
    next();
  };
}
