import type { RequestHandler } from "express";
import { type AuthUser, type Role } from "./permissions";

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

export interface LoginInput {
  identifier: string;
  password: string;
  verify: (identifier: string, password: string) => Promise<AuthUser | null>;
}

/**
 * Authenticates a user against the injected credential verifier and resolves
 * the active session user. Inactive accounts never resolve (AC-010).
 */
export async function login(input: LoginInput): Promise<AuthUser | null> {
  const user = await input.verify(input.identifier, input.password);
  if (user === null || user.status !== "active") {
    return null;
  }
  return user;
}

/**
 * Ends a session for the given user. Session store wiring is deferred to the
 * auth/session integration task; the hook point is here.
 */
export function logout(user: AuthUser): void {
  // Session teardown hook (no session store in the current scaffold).
  void user;
}

/**
 * Express middleware factory: allows the request through when the authenticated
 * user holds one of the required roles AND is active; otherwise responds 403.
 */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, res, next) => {
    const user = req.user;
    if (
      user !== undefined &&
      user !== null &&
      user.status === "active" &&
      roles.includes(user.role)
    ) {
      next();
      return;
    }
    res.status(403).json({ error: "Anda tidak memiliki izin untuk melakukan aksi ini." });
  };
}

