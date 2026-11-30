import { describe, it, expect } from "vitest";
import { can, canCreateOnBehalf, type AuthUser, type TicketAccess } from "../../src/auth/permissions";

const requesterA: AuthUser = { id: "user-requester-a", role: "requester", status: "active" };
const requesterB: AuthUser = { id: "user-requester-b", role: "requester", status: "active" };
const itAgent: AuthUser = { id: "user-it-agent", role: "it_agent", status: "active" };
const admin: AuthUser = { id: "user-admin", role: "admin", status: "active" };

const ticketA: TicketAccess = { requesterId: requesterA.id, assignedAgentId: null };
const ticketB: TicketAccess = { requesterId: requesterB.id, assignedAgentId: null };

describe("permissions", () => {
  it("requester cannot read another requester ticket", () => {
    expect(can(requesterA, "read", ticketB)).toBe(false);
  });

  it("it_agent can read internal notes", () => {
    expect(can(itAgent, "readInternal", ticketA)).toBe(true);
  });

  it("requester can read own ticket", () => {
    expect(can(requesterA, "read", ticketA)).toBe(true);
  });

  it("requester cannot read internal notes of own ticket", () => {
    expect(can(requesterA, "readInternal", ticketA)).toBe(false);
  });

  it("it_agent can read internal notes of any ticket in scope", () => {
    expect(can(itAgent, "readInternal", ticketB)).toBe(true);
  });

  it("requester can create a ticket", () => {
    expect(can(requesterA, "create", undefined)).toBe(true);
  });

  it("it_agent can create a ticket on behalf of a requester (design §7.2 / PRD §4.4 WAJIB)", () => {
    expect(can(itAgent, "create", undefined)).toBe(true);
    expect(canCreateOnBehalf(itAgent, requesterA)).toBe(true);
  });

  it("admin can create a ticket on behalf of a requester (design §7.2 / PRD §4.4 WAJIB)", () => {
    expect(can(admin, "create", undefined)).toBe(true);
    expect(canCreateOnBehalf(admin, requesterB)).toBe(true);
  });

  it("staff cannot create a ticket on behalf of another staff member (no impersonation)", () => {
    expect(canCreateOnBehalf(itAgent, itAgent)).toBe(false);
    expect(canCreateOnBehalf(admin, itAgent)).toBe(false);
    expect(canCreateOnBehalf(itAgent, admin)).toBe(false);
  });

  it("staff cannot create a ticket on behalf of an inactive requester (fail closed, AC-010)", () => {
    const inactiveRequester = { ...requesterA, status: "inactive" as const };
    expect(canCreateOnBehalf(itAgent, inactiveRequester)).toBe(false);
    expect(canCreateOnBehalf(admin, inactiveRequester)).toBe(false);
    expect(canCreateOnBehalf(inactiveRequester, requesterA)).toBe(false);
  });

  it("requester can create a ticket only for themselves", () => {
    expect(canCreateOnBehalf(requesterA, requesterA)).toBe(true);
    expect(canCreateOnBehalf(requesterA, requesterB)).toBe(false);
  });

  it("requester cannot update, assign, or transition tickets", () => {
    expect(can(requesterA, "update", ticketA)).toBe(false);
    expect(can(requesterA, "assign", ticketA)).toBe(false);
    expect(can(requesterA, "transition", ticketA)).toBe(false);
  });

  it("it_agent can update, assign, transition, and comment on tickets", () => {
    expect(can(itAgent, "update", ticketA)).toBe(true);
    expect(can(itAgent, "assign", ticketA)).toBe(true);
    expect(can(itAgent, "transition", ticketA)).toBe(true);
    expect(can(itAgent, "comment", ticketA)).toBe(true);
  });

  it("requester can comment on own ticket but not on another requester ticket", () => {
    expect(can(requesterA, "comment", ticketA)).toBe(true);
    expect(can(requesterA, "comment", ticketB)).toBe(false);
  });

  it("inactive users hold no permissions", () => {
    const inactiveRequester = { ...requesterA, status: "inactive" as const };
    expect(can(inactiveRequester, "read", ticketA)).toBe(false);
    expect(can(inactiveRequester, "create", undefined)).toBe(false);
  });

  it("admin can read internal notes and manage tickets like staff", () => {
    expect(can(admin, "readInternal", ticketA)).toBe(true);
    expect(can(admin, "update", ticketA)).toBe(true);
  });
});
