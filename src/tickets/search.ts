import { DEFAULT_TICKET_PRIORITY, isDesignCategory, type Ticket, type TicketStatus } from "../domain/types";

/**
 * Search and queue-ordering rules for the IT support ticket workspace
 * (design doc §7.2: Petugas IT "mencari dan memfilter tiket"; PRD §13: Pencarian dan antrean).
 */

/**
 * Filters for ticket search (design doc §7.2 / PRD §13).
 *
 * - `requesterId` scopes the result set to a single requester (AC-028); staff omit it
 *   to search the whole office scope (AC-007).
 * - Free-text `search` matches ticket number, title, description, requester, or assignee.
 * - The remaining fields are exact-match structured filters.
 */
export interface TicketSearchFilters {
  requesterId?: string | null;
  search?: string | null;
  category?: string | null;
  status?: TicketStatus | null;
  prioritas?: string | null;
  penanggungJawab?: string | null;
  lokasi?: string | null;
  createdFrom?: Date | null;
  createdTo?: Date | null;
  updatedFrom?: Date | null;
  updatedTo?: Date | null;
  tenggatFrom?: Date | null;
  tenggatTo?: Date | null;
}

const QUEUE_UNPRIORITIZED_RANK = 5;

/**
 * Design priority scale ranks (PRD §7.1: P1 - Kritis .. P4 - Rendah), lower rank = higher priority.
 * Keys are matched case-insensitively (including Indonesian labels).
 */
const QUEUE_PRIORITY_RANKS: Readonly<Record<string, number>> = {
  "p1 - kritis": 1,
  "p1": 1,
  kritis: 1,
  "p2 - tinggi": 2,
  "p2": 2,
  tinggi: 2,
  "p3 - normal": 3,
  "p3": 3,
  normal: 3,
  "p4 - rendah": 4,
  "p4": 4,
  rendah: 4,
};

/**
 * Priority rank for queue ordering: smaller number means higher priority and comes first.
 * Un-prioritized tickets ("Belum ditentukan" before triage, or unknown values) rank last.
 */
export function priorityRank(prioritas: string | null | undefined): number {
  const value = (prioritas ?? "").trim().toLowerCase();
  if (value === "" || value === DEFAULT_TICKET_PRIORITY.toLowerCase()) {
    return QUEUE_UNPRIORITIZED_RANK;
  }
  const rank = QUEUE_PRIORITY_RANKS[value];
  return rank !== undefined ? rank : QUEUE_UNPRIORITIZED_RANK;
}

/**
 * Whether a ticket has an overdue follow-up (design doc §7.4 / PRD §13): a design ticket
 * whose requested design deadline (tenggat) has already passed. Waiting-state follow-ups
 * without a persisted follow-up date are tracked through the design deadline on v1.
 */
export function isOverdue(ticket: Ticket, now: Date = new Date()): boolean {
  if (!isDesignCategory(ticket.kategori)) {
    return false;
  }
  return ticket.tenggat !== null && ticket.tenggat.getTime() < now.getTime();
}

/**
 * Searches a candidate ticket set by the approved filter criteria (design doc §7.2 /
 * PRD §13: nomor tiket, judul/deskripsi, nama/email pelapor, kategori, status, prioritas,
 * penanggung jawab, lokasi, tanggal dibuat/diubah, dan tenggat desain).
 *
 * Requester scope (AC-006 / AC-028): when `requesterId` is set, only that requester's
 * tickets are returned; staff omit it to search the office-wide scope.
 *
 * Terminal tickets (Selesai / Ditutup / Dibatalkan) are kept in the result set so staff
 * can still find them (AC-027).
 */
export async function searchTickets(
  filters: TicketSearchFilters,
  tickets: Ticket[],
): Promise<Ticket[]> {
  const searchTerm = (filters.search ?? "").trim().toLowerCase();

  const results: Ticket[] = [];
  for (const ticket of tickets) {
    if (!ticketMatches(ticket, filters, searchTerm)) {
      continue;
    }
    results.push(ticket);
  }
  return results;
}

function ticketMatches(ticket: Ticket, filters: TicketSearchFilters, searchTerm: string): boolean {
  if (filters.requesterId && ticket.createdBy !== filters.requesterId) {
    return false;
  }
  if (filters.category && ticket.kategori !== filters.category) {
    return false;
  }
  if (filters.status && ticket.status !== filters.status) {
    return false;
  }
  if (filters.prioritas && ticket.prioritas !== filters.prioritas) {
    return false;
  }
  if (filters.penanggungJawab && (ticket.penanggungJawab ?? "") !== filters.penanggungJawab) {
    return false;
  }
  if (filters.lokasi && (ticket.lokasi ?? "") !== filters.lokasi) {
    return false;
  }
  if (filters.createdFrom && ticket.createdAt < filters.createdFrom) {
    return false;
  }
  if (filters.createdTo && ticket.createdAt > filters.createdTo) {
    return false;
  }
  if (filters.updatedFrom && ticket.updatedAt < filters.updatedFrom) {
    return false;
  }
  if (filters.updatedTo && ticket.updatedAt > filters.updatedTo) {
    return false;
  }
  if (filters.tenggatFrom && (ticket.tenggat === null || ticket.tenggat < filters.tenggatFrom)) {
    return false;
  }
  if (filters.tenggatTo && (ticket.tenggat === null || ticket.tenggat > filters.tenggatTo)) {
    return false;
  }
  if (searchTerm) {
    const haystack = [
      ticket.nomorTiket,
      ticket.judul,
      ticket.deskripsi,
      ticket.createdBy,
      ticket.penanggungJawab ?? "",
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(searchTerm)) {
      return false;
    }
  }
  return true;
}

/**
 * Builds the agent queue from a candidate ticket set, ordered per design doc §7.2 / PRD §13:
 * - priority descending (high priority first; un-prioritized tickets last);
 * - design deadline nearest first (design tickets with tenggat; overdue design deadlines first);
 * - oldest un-triaged first;
 * - overdue follow-up first;
 * - final tie-break: oldest first.
 *
 * Terminal tickets are kept in the queue so staff can still find them (AC-027).
 */
export async function buildQueue(tickets: Ticket[], now: Date = new Date()): Promise<Ticket[]> {
  const queue = [...tickets];
  queue.sort((a, b) => compareQueueTickets(a, b, now));
  return queue;
}

function compareQueueTickets(a: Ticket, b: Ticket, now: Date): number {
  // 1. Priority descending: higher priority first, un-prioritized last.
  const byPriority = priorityRank(a.prioritas) - priorityRank(b.prioritas);
  if (byPriority !== 0) {
    return byPriority;
  }

  // 2. Design deadline nearest first: design tickets with a closer (earlier) deadline first.
  const deadlineA = a.tenggat ? a.tenggat.getTime() : Number.POSITIVE_INFINITY;
  const deadlineB = b.tenggat ? b.tenggat.getTime() : Number.POSITIVE_INFINITY;
  if (deadlineA !== deadlineB) {
    return deadlineA - deadlineB;
  }

  const unTriagedA = a.status === "Baru";
  const unTriagedB = b.status === "Baru";
  const createdA = a.createdAt.getTime();
  const createdB = b.createdAt.getTime();

  // 3. Oldest un-triaged first (status "Baru" = belum ditinjau); un-triaged surface ahead of
  //    triaged tickets within the same queue position, oldest first within each group.
  if (unTriagedA !== unTriagedB) {
    return unTriagedA ? -1 : 1;
  }
  if (createdA !== createdB) {
    return createdA - createdB;
  }

  // 4. Overdue follow-up first (design deadline already passed).
  const overdueA = isOverdue(a, now);
  const overdueB = isOverdue(b, now);
  if (overdueA !== overdueB) {
    return overdueA ? -1 : 1;
  }

  // 5. Final tie-break: all ordering keys are equal, so the tickets are equivalent for
  //    queue ordering purposes; Array#sort is stable, so ties keep their incoming order.
  return 0;
}
