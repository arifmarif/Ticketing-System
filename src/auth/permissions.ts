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
 */
export interface TicketAccess {
  id?: string;
  nomorTiket?: string;
  requesterId: string;
  assignedAgentId: string | null;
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
 *   read internal notes (never for requesters).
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
    case "create":
      // Only requesters submit tickets in v1 (design doc §7.2).
      return user.role === "requester";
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
