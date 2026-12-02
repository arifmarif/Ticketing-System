import { isTerminalTicketStatus, type TicketStatus } from "../domain/types";

/**
 * Role definitions and permission rules for the ticketing app
 * (design doc §7.2: Pengguna/pelapor, Petugas IT, Administrator).
 */

export const ROLES = ["requester", "it_agent", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = ["active", "inactive"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/**
 * Authenticated user context resolved by the auth module.
 */
export interface AuthUser {
  id: string;
  role: Role;
  status: AccountStatus;
}

/**
 * Permission actions recognized by `can` (design doc §7.2 permission matrix).
 */
export const PERMISSION_ACTIONS = [
  "create",
  "read",
  "readInternal",
  "update",
  "assign",
  "transition",
  "comment",
] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/**
 * Ticket fields needed by the permission layer to decide access.
 * `requesterId` is the user who opened the ticket; `assignedAgentId` is the
 * IT agent currently assigned (design doc §7.3: pelapor / penanggung jawab).
 * `status` is the current ticket status (design doc §7.1) used for status-aware
 * permission decisions such as terminal-ticket write blocking (design doc §7.2 / PRD §8.5).
 */
export interface TicketAccess {
  id?: string;
  nomorTiket?: string;
  requesterId: string;
  assignedAgentId: string | null;
  status?: TicketStatus | null;
}

const STAFF_ROLES: readonly Role[] = ["it_agent", "admin"];

export function isStaffRole(role: Role): boolean {
  return STAFF_ROLES.includes(role);
}

/**
 * Server-side authorization decision (NFR-001 / NFR-002).
 *
 * - Requesters manage their own tickets: create, read own, comment own.
 * - IT staff (it_agent / admin) manage all tickets in the office scope and may
 *   read internal notes (never for requesters); they may also create a ticket
 *   on behalf of a requester (design doc §7.2 / PRD §4.4 WAJIB — Membuat tiket).
 * - Status transitions, assignment, and field updates are staff-only; the
 *   workflow-level transition rules themselves are owned by the tickets module.
 * - Inactive accounts hold no permissions (AC-010).
 */
export function can(
  user: AuthUser | null | undefined,
  action: PermissionAction,
  ticket?: TicketAccess | null
): boolean {
  if (user === null || user === undefined || user.status !== "active") {
    return false;
  }

  switch (action) {
    case "create": {
      // Design doc §7.2 / PRD §4.4 (WAJIB) — Membuat tiket matrix:
      // Pengguna: Ya; Petugas IT: "Ya, bila membuat atas nama pelapor"; Admin: Ya.
      // - Requester: may create a ticket for themselves (self-creation; the requester
      //   identity is the authenticated actor and is never taken from client input).
      // - IT staff (it_agent) / admin: may create a ticket on behalf of a requester
      //   ("membuat atas nama pelapor"); staff cannot impersonate another staff member
      //   (the on-behalf requester must be a requester account — see canCreateOnBehalf).
      if (user.role === "requester") {
        return true;
      }
      return isStaffRole(user.role);
    }
    case "read":
      if (isStaffRole(user.role)) {
        // Office-wide visibility handled by later search/queue tasks; staff
        // may read any ticket within their scope.
        return true;
      }
      return ticket != null && ticket.requesterId === user.id;
    case "readInternal":
      // Internal notes are never visible to requesters (NFR-002).
      return isStaffRole(user.role);
    case "update":
    case "assign":
    case "transition":
      // Field updates, assignment, and status transitions are IT-staff only.
      // Requester reopen window intentionally not implemented (v1 decision).
      return isStaffRole(user.role);
    case "comment":
      if (isStaffRole(user.role)) {
        // Staff may write public comments and internal notes.
        return true;
      }
      // Requesters may comment on their own tickets (public comments only).
      return ticket != null && ticket.requesterId === user.id;
    default:
      return false;
  }
}

/**
 * Whether `actor` may write a ticket update (field update / assignment, design doc §7.2:
 * status workflow transitions remain owned by the tickets status module).
 *
 * - IT staff (it_agent / admin) may update tickets; requesters never hold the `update` right
 *   (v1 decision: field updates and assignments are staff-only — design doc §7.2 / PRD §8.5).
 * - Terminal tickets (Selesai / Ditutup / Dibatalkan) accept no further writes (design doc §7.1 /
 *   PRD §8.5: write-after-close is blocked); reopening happens through the staff status transition
 *   flow with a mandatory recorded reason.
 */
export function canWriteTicket(user: AuthUser | null | undefined, ticket?: TicketAccess | null): boolean {
  if (user === null || user === undefined || user.status !== "active") {
    return false;
  }
  if (!isStaffRole(user.role)) {
    // Field updates and assignments are IT-staff only (design doc §7.2 / PRD §8.5).
    return false;
  }
  if (ticket != null && isTerminalTicketStatus(ticket.status)) {
    // Design doc §7.1 / PRD §8.5: write-after-close is blocked; reopen flows through the
    // staff status transition with a mandatory recorded reason.
    return false;
  }
  return true;
}

/**
 * Whether `actor` may create a ticket on behalf of `requester`
 * (design doc §7.2 / PRD §4.4 WAJIB — Membuat tiket matrix: Petugas IT
 * "Ya, bila membuat atas nama pelapor"; Administrator: Ya).
 *
 * - A requester may create a ticket for themselves (self-creation; the requester
 *   identity is the authenticated actor and is never client-supplied).
 * - IT staff (it_agent) / admin may create a ticket on behalf of a requester.
 * - Staff cannot impersonate another staff member as the on-behalf requester: the
 *   on-behalf requester must be a requester account.
 * - The on-behalf requester must hold an active account (AC-010 / design §7.2): inactive
 *   accounts hold no permissions and may not receive on-behalf tickets; the check fails
 *   closed.
 */
export function canCreateOnBehalf(
  user: AuthUser | null | undefined,
  requester: AuthUser | null | undefined,
): boolean {
  if (user === null || user === undefined || user.status !== "active") {
    return false;
  }
  if (requester === null || requester === undefined) {
    return false;
  }
  if (user.role === "requester") {
    // Requester self-creation: the requester may only create for themselves.
    return requester.id === user.id;
  }
  // IT staff (it_agent / admin) create on behalf of a requester; impersonating a staff
  // member as the on-behalf requester is not permitted, and the on-behalf requester must
  // hold an active account (AC-010 / design §7.2 — fail closed).
  return isStaffRole(user.role) && requester.role === "requester" && requester.status === "active";
}
