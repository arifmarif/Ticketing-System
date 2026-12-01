import { Router } from "express";
import { login } from "../../auth/auth";
import { createMemorySessionStore, type SessionStore } from "../session";
import { extractBearerToken } from "../middleware";
import type { ApiAppDeps } from "../deps";

/**
 * Auth REST routes (design doc §7.2: internal accounts; PRD §11 login).
 * `POST /api/auth/login` resolves the caller through the injected credential
 * verifier and issues a bearer session token; `POST /api/auth/logout` destroys it.
 */
export function createAuthRouter(deps: ApiAppDeps = {}): Router {
  const router = Router();
  const sessionStore: SessionStore = deps.sessionStore ?? createMemorySessionStore();

  router.post("/login", async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (identifier === "" || password === "") {
      res.status(400).json({ error: "Identitas dan kata sandi wajib diisi." });
      return;
    }

    const user = await login({
      identifier,
      password,
      verify: deps.verifyLogin ?? (async () => null),
    });

    if (user === null) {
      res.status(401).json({ error: "Identitas atau kata sandi salah." });
      return;
    }

    const session = sessionStore.create(user);
    res.status(200).json({
      token: session.token,
      user: { id: user.id, role: user.role, status: user.status },
    });
  });

  router.post("/logout", (req, res) => {
    const token = extractBearerToken(req);
    sessionStore.destroy(token);
    res.status(204).end();
  });

  return router;
}
