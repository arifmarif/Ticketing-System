# Sistem Ticketing IT Support — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete Sistem Ticketing IT Support web application (PRD v2.0, full build) — an internal web ticketing app where employees (requesters) create and track tickets and IT agents triage, prioritize, handle, resolve, and close them — satisfying the PRD's required behaviors and acceptance criteria.

**Architecture:** Monolithic full build per approved design: server-authoritative authorization on every read/write, REST/JSON API + web frontend, relational persistence, append-only activity/audit history, private file storage, server-generated unique ticket numbers.

**Tech Stack:** Node.js + TypeScript, Express REST API, relational database (PostgreSQL), web frontend consuming the API, SMTP email (initial notification channel).

**Spec:** `E:\Ticketing System\docs\superpowers\specs\2026-11-27-it-ticketing-system-design.md`

## Global Constraints

- PRD requirements marked **WAJIB** are binding; approved design decisions adopted (stakeholder, 2026-11-28): no requester reopen window on v1 (reopen via IT agent only), no SLA on v1, retention 12 months, design/access changes require approval.
- NFR-007: system and user-facing messages in Bahasa Indonesia. NFR-008: consistent time storage, display in configured office timezone.
- NFR-001 / NFR-002: server/database-side authorization on every read/write; internal notes never leak via API, notifications, browser logs, or private files.
- NFR-003: no false success, no partial ticket. NFR-004: critical changes store actor and time. NFR-005: email failure must not lose data; failure recorded.
- FR-004: ticket number server-generated, unique, immutable, format IT-YYYY-NNNNN, year from office timezone.
- FR-003 / FR-005: kategori wajib; judul wajib after trim 5–120 chars; deskripsi wajib after trim min 10 chars; urgensi awal wajib.

## Review Focus

1. Concurrent edits by two IT agents — reject or record both activities (PRD §17).
2. Submit retry after network failure must not create duplicates if first submit succeeded (PRD §17).
3. Email failure must not block persistence and must be recorded (PRD §17 / NFR-005).
4. Internal notes must not leak via API, notifications, logs, or files (NFR-002).
5. Design deadline must not be treated as approval or auto-priority (PRD §10.4, AC-025).

---

## File Map

- Spec: `E:\Ticketing System\docs\superpowers\specs\2026-11-27-it-ticketing-system-design.md`
- Plan: `E:\Ticketing System\docs\superpowers\plans\2026-11-28-it-ticketing-system.md`
- Domain: `src/domain/types.ts`, `src/domain/ticket-number.ts`, `src/domain/activity.ts`
- Persistence: `src/db/client.ts`, `src/db/schema.sql`
- Auth: `src/auth/*` (auth + permissions)
- Tickets: `src/tickets/*` (validation, create, status, search)
- Comments: `src/comments/*`
- Attachments: `src/attachments/*`
- Notifications: `src/notifications/*`
- API: `src/api/*` (routes)
- Web: `src/web/*` (frontend)
- Tests: `tests/*` (unit, integration, AC)

## Tasks

### Task 1: Scaffold full-stack project foundation

**Files:**
- Create: `package.json`, `tsconfig.json`, `src/index.ts`, `src/app.ts`, `src/config.ts`, `tests/app.test.ts`, `.env.example`
- Test: `tests/app.test.ts`

**Interfaces:**
- Produces: `createApp()` returning an Express app; green test baseline with test runner installed.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from "vitest";
import { createApp } from "../src/app";

describe("app", () => {
  it("creates an express app", () => {
    const app = createApp();
    expect(app).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/app.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement minimal `createApp()`**

One line: create and return configured Express app.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/app.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add package.json tsconfig.json src tests .env.example
git commit -m "chore: scaffold ticketing app foundation"
```

### Task 2: Persistence — schema, ticket numbers, activity/audit

**Files:**
- Create: `src/db/schema.sql`, `src/db/client.ts`, `src/domain/types.ts`, `src/domain/ticket-number.ts`, `src/domain/activity.ts`
- Test: `tests/db/ticket-number.test.ts`, `tests/domain/activity.test.ts`

**Interfaces:**
- Produces: `generateTicketNumber(db: DbClient, date: Date): Promise<string>` returning `IT-YYYY-NNNNN`; `recordActivity(input: ActivityInput): Promise<void>` writing activity row with before/after/reason.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/domain/ticket-number.test.ts
import { describe, it, expect } from "vitest";
import { generateTicketNumber } from "../../src/domain/ticket-number";
import type { DbClient } from "../../src/db/client";

describe("generateTicketNumber", () => {
  it("formats IT-YYYY-NNNNN", async () => {
    const stubDb = {} as unknown as DbClient;
    const num = await generateTicketNumber(stubDb, new Date("2026-11-28T09:00:00Z"));
    expect(num).toMatch(/^IT-2026-\d{5}$/);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/db/ticket-number.test.ts tests/domain/activity.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement ticket number + activity modules against schema**

One line per module: pure formatting/persistence logic wired to schema.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/db/ticket-number.test.ts tests/domain/activity.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/db src/domain tests/db tests/domain
git commit -m "feat: add ticketing persistence, ticket numbers, activity"
```

### Task 3: Auth, roles, permission enforcement

**Files:**
- Create: `src/auth/auth.ts`, `src/auth/permissions.ts`
- Test: `tests/auth/permissions.test.ts`

**Interfaces:**
- Produces: `login(...)`, `logout(...)`, `requireRole(...)` middleware; `can(user, action, ticket): boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/auth/permissions.test.ts
describe("permissions", () => {
  it("requester cannot read another requester ticket", () => {
    expect(can(userA, "read", ticketB)).toBe(false);
  });
  it("it_agent can read internal notes", () => {
    expect(can(agent, "readInternal", ticket)).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**
- [ ] **Step 3: Implement auth + permissions**
- [ ] **Step 4: Run tests to verify they pass**
- [ ] **Step 5: Commit**

### Task 4: Ticket creation, validation, category fields

**Files:**
- Create: `src/tickets/validation.ts`, `src/tickets/create.ts`
- Test: `tests/tickets/validation.test.ts`, `tests/tickets/create.test.ts`

**Interfaces:**
- Produces: `validateTicketInput(input): ValidationResult`; `createTicket(input): Promise<Ticket>` (creates ticket + `ticket_created` activity + attachments).

Design-category coverage (PRD §10.4): brief completeness flag, requested design deadline that is not yet approval, draft versions that do not overwrite prior drafts, revision comments linked to version (AC-022 … AC-025).

- [ ] **Step 1: Write the failing tests**

```ts
// tests/tickets/validation.test.ts
describe("ticket validation", () => {
  it("rejects title shorter than 5 chars", () => {
    expect(validateTicketInput({ title: "Fix" }).valid).toBe(false);
  });
  it("rejects description under 10 chars", () => {
    expect(validateTicketInput({ description: "x" }).valid).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**
- [ ] **Step 3: Implement validation + creation**
- [ ] **Step 4: Run tests to verify they pass**
- [ ] **Step 5: Commit**

### Task 5: Status workflow and transitions

**Files:**
- Create: `src/tickets/status.ts`
- Test: `tests/tickets/status.test.ts`

**Interfaces:**
- Produces: `ALLOWED_TRANSITIONS: Record<TicketStatus, TicketStatus[]>`; `validateTransition(ticket, to, actor, context): TransitionResult`; triage responsibilities (FR-013): agent sets dampak, urgensi hasil triage, prioritas final, penanggung jawab; duplicate handling (FR-014) recorded with link to main ticket.

- [ ] **Step 1: Write the failing tests**

```ts
describe("status transitions", () => {
  it("rejects unlisted transition", () => {
    expect(validateTransition(ticket, "Selesai", "Petugas", ctx).allowed).toBe(false);
  });
  it("rejects transition to Selesai when resolution note is empty", () => {
    const result = validateTransition(ticket, "Selesai", "Petugas", ctx);
    expect(result.allowed).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**
- [ ] **Step 3: Implement status module**
- [ ] **Step 4: Run tests to verify they pass**
- [ ] **Step 5: Commit**

### Task 6: Comments and internal notes visibility

**Files:**
- Create: `src/comments/comments.ts`
- Test: `tests/comments/comments.test.ts`

**Interfaces:**
- Produces: `addComment(ticketId, author, visibility, body, attachmentIds)`.

- [ ] **Step 1: Write failing test — requester cannot read internal note.
- [ ] **Step 2: Run tests to verify they fail.**
- [ ] **Step 3: Implement comment module with visibility rules.**
- [ ] **Step 4: Run tests to verify they pass.**
- [ ] **Step 5: Commit.**

### Task 7: Attachments and file security

**Files:**
- Create: `src/attachments/attachments.ts`
- Test: `tests/attachments/attachments.test.ts`

**Interfaces:**
- Produces: `validateUpload(file): UploadValidationResult`; `storeAttachment(...)`; `getAttachment(ticketId, attachmentId, actor)`.

- [ ] Steps: reject >10MB, non-allowlist type, max 5/ticket; private storage; per-request permission check.

### Task 8: Notifications and email failure handling

**Files:**
- Create: `src/notifications/notifications.ts`
- Test: `tests/notifications/notifications.test.ts`

**Interfaces:**
- Produces: `notify(ticket, event, payload): Promise<NotificationResult>`; initial events: ticket_created, assignment, public_comment, user_reply, status_change, priority_change, awaiting_user, resolved, closed, cancelled.

- [ ] Steps: email channel sends; internal notes excluded; failure recorded not blocking save.

### Task 9: Search, filter, queue ordering

**Files:**
- Create: `src/tickets/search.ts`
- Test: `tests/tickets/search.test.ts`

**Interfaces:**
- Produces: `searchTickets(filters): Promise<Ticket[]>`, `buildQueue(tickets): Promise<Ticket[]>`.

- [ ] Steps: filters per §13; queue order: priority desc, oldest un-triaged, design deadline nearest, overdue follow-up; terminal tickets findable.

### Task 10: Acceptance criteria and cross-cutting integration coverage

**Files:**
- Create: `tests/ac/ac.test.ts`

**Interfaces:** none.

- [ ] Steps: map AC-001…AC-028 to tests; run integration flows for exceptions §17.

## Execution Handoff

After saving and self-reviewing the plan, link it for the human partner to read.

"Plan complete and saved to `docs/superpowers/plans/2026-11-28-it-ticketing-system.md`. Please review the plan. Which execution approach would you prefer?

- **Subagent-driven** - A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.
- **Native** - I implement every task myself in this session, the way this harness runs work, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest; no independent review until the end. Runs well with a mid-tier session model, since the plan carries the design.

**For this plan I recommend <one>, because <one sentence from the plan: how much the tasks depend on each other's interfaces, how many there are, what a shipped mistake would cost>. Does the plan capture what you want, and which approach should we use?"
