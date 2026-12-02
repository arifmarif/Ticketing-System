import { config } from "../config";
import { type Ticket } from "../domain/types";

/**
 * Notification events owned by the notifications module (design doc §7.2 / §7.3,
 * PRD FR-004..FR-007, AC-008 / AC-017 / AC-021).
 *
 * - `ticket_created`: requester submitted a new ticket (system actor).
 * - `assignment`: ticket assigned to an IT agent (FR-013).
 * - `public_comment`: requester or staff added a public comment (design §7.2).
 * - `user_reply`: requester replied while the ticket was awaiting user information (AC-017).
 * - `status_change`: ticket status transitioned (design §7.1).
 * - `priority_change`: final triage priority set (FR-013).
 * - `awaiting_user`: staff asked the requester for information (AC-014).
 * - `resolved` / `closed` / `cancelled`: ticket lifecycle outcomes.
 *
 * Internal notes (`catatan internal`) are deliberately absent from this set so they
 * never trigger notifications (design doc §7.2 / NFR-002 / AC-008).
 */
export const NOTIFICATION_EVENTS = [
  "ticket_created",
  "assignment",
  "public_comment",
  "user_reply",
  "status_change",
  "priority_change",
  "awaiting_user",
  "resolved",
  "closed",
  "cancelled",
] as const;

export type TicketNotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

/** Operational ops inbox used as the initial notification recipient (design decision #3). */
export const DEFAULT_OPS_EMAIL = process.env.OPS_EMAIL ?? "ops@example.com";

/** Sender address for notification emails (design decision #3; SMTP_FROM placeholder). */
export const DEFAULT_SMTP_FROM = process.env.SMTP_FROM ?? "no-reply@example.com";

/**
 * Event-specific notification payload. Field-level detail mirrors the ticket
 * fields that changed or the message content produced by the triggering flow
 * (design doc §7.3 activity before/after semantics; NFR-007 Bahasa Indonesia).
 */
export interface NotificationPayload {
  /** Actor who triggered the event (user id, or "sistem" for system events). */
  actorId?: string | null;
  /** Actor display name (Bahasa Indonesia preferred; NFR-007). */
  actorName?: string | null;
  /** Email recipient resolved for requester-facing events (user directory wiring pending). */
  recipientEmail?: string | null;
  /** Assigned agent reference (user id or email) for staff-facing events (FR-013). */
  assignee?: string | null;
  /** Assigned agent email resolved for staff-facing events. */
  assigneeEmail?: string | null;
  /** Field before-value for changes (e.g. previous status). */
  from?: string | null;
  /** Field after-value for changes (e.g. new status). */
  to?: string | null;
  /** Free-text reason / note carried by the event (NFR-004 critical changes keep actor + reason). */
  reason?: string | null;
  /** Comment text for public comment / user reply events. */
  body?: string | null;
  /** Question or action requested to the requester (design §7.1 awaiting_user condition). */
  question?: string | null;
}

/** Delivery failure recorded for a recipient (NFR-005: failure is recorded, not thrown away). */
export interface NotificationFailure {
  recipient: string;
  error: string;
}

/**
 * Outcome of a notification fan-out attempt (design doc §7.2 recipient ops email,
 * design decision #3; NFR-005 email failure must not lose ticket data).
 */
export interface NotificationResult {
  event: TicketNotificationEvent;
  recipients: string[];
  delivered: boolean;
  failures: NotificationFailure[];
}

/** Email message produced by the notification channel (initial channel: email, design decision #3). */
export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
}

/** Delivery outcome of a single email send (SMTP placeholders: SMTP_HOST/PORT/USER/PASS, OPS_EMAIL, SMTP_FROM). */
export interface EmailDeliveryResult {
  delivered: boolean;
  error?: string | null;
}

/** Email channel sender port (SMTP transport wiring deferred to the email infrastructure task). */
export interface EmailSender {
  sendEmail: (message: EmailMessage) => Promise<EmailDeliveryResult>;
}

/** Injection points for the notification use case (task-mandated positional params + trailing collaborators). */
export interface NotifyDeps {
  emailSender?: EmailSender;
  recipients?: string[];
  opsEmail?: string;
  now?: Date;
}

const NOTIFICATION_EVENT_SET: ReadonlySet<string> = new Set<string>(NOTIFICATION_EVENTS);

/**
 * Whether the given event participates in notifications. Internal notes and any
 * other excluded event never notify (design doc §7.2 / NFR-002 / AC-008).
 */
export function isNotificationEvent(event: string): event is TicketNotificationEvent {
  return NOTIFICATION_EVENT_SET.has(event);
}

/** Bahasa Indonesia notification titles per event (NFR-007). */
const EVENT_NOTIFICATION_TITLES: Record<TicketNotificationEvent, string> = {
  ticket_created: "Tiket Baru",
  assignment: "Penugasan Tiket",
  public_comment: "Komentar Publik Tiket",
  user_reply: "Balasan Pengguna Tiket",
  status_change: "Perubahan Status Tiket",
  priority_change: "Perubahan Prioritas Tiket",
  awaiting_user: "Menunggu Informasi Pengguna",
  resolved: "Tiket Selesai",
  closed: "Tiket Ditutup",
  cancelled: "Tiket Dibatalkan",
};

/**
 * Formats an instant in the configured office timezone (NFR-008) for notification text.
 */
function formatOfficeDateTime(date: Date | null | undefined): string {
  const time = date ?? new Date();
  try {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: config.officeTimezone,
      dateStyle: "medium",
      timeStyle: "medium",
    }).format(time);
  } catch {
    return time.toISOString();
  }
}

/**
 * Builds the ticket detail URL used in notification emails (design doc §11.2 / PRD §11.2).
 *
 * Notification content must include the ticket number, a summary, the relevant status, and a
 * login-required ticket link. The link points at the authenticated ticket detail page and
 * therefore requires login to view (never a public/permanent link).
 */
export function buildTicketUrl(ticketNumber: string): string {
  return `${config.appUrl}/tickets/${ticketNumber}`;
}

/**
 * Renders the notification email subject and body (Bahasa Indonesia, NFR-007) for a ticket event.
 */
export interface RenderedNotification {
  subject: string;
  body: string;
}

export function renderNotification(
  ticket: Ticket,
  event: TicketNotificationEvent,
  payload: NotificationPayload,
  now: Date = new Date(),
): RenderedNotification {
  const title = EVENT_NOTIFICATION_TITLES[event];
  const actor = payload.actorName ?? (payload.actorId ? `pengguna ${payload.actorId}` : "sistem");

  const lines: string[] = [
    "Halo,",
    "",
    `Notifikasi tiket ${ticket.nomorTiket}: ${title} (oleh ${actor})`,
    `Nomor tiket: ${ticket.nomorTiket}`,
    `Judul: ${ticket.judul}`,
    `Kategori: ${ticket.kategori}`,
    `Status: ${ticket.status}`,
  ];

  if (event === "status_change") {
    lines.push(`Status sebelumnya: ${payload.from ?? "-"}`);
    lines.push(`Status setelah: ${payload.to ?? "-"}`);
  }

  if (payload.assignee) {
    lines.push(`Penanggung jawab: ${payload.assignee}`);
  }

  if (payload.body) {
    lines.push(`Isi: ${payload.body}`);
  }

  if (payload.question) {
    lines.push(`Pertanyaan: ${payload.question}`);
  }

  if (payload.reason) {
    lines.push(`Alasan: ${payload.reason}`);
  }

  // Design doc §11.2 / PRD §11.2 (WAJIB): notification content carries the ticket number,
  // summary, relevant status, and a login-required ticket link.
  lines.push(`Link tiket (memerlukan login): ${buildTicketUrl(ticket.nomorTiket)}`);

  lines.push(`Waktu: ${formatOfficeDateTime(now)}`);
  lines.push("", "Salam IT Support,", "Dinas Teknologi Informasi");

  const subject = `${title} (${ticket.nomorTiket})`;
  const body = lines.join("\n");

  return { subject, body };
}

/**
 * Resolves the email recipient list for a ticket notification event.
 *
 * - Explicit recipients (deps.recipients) win when provided (caller-resolved fan-out).
 * - `ticket_created` notifies the ops inbox (design decision #3).
 * - Staff-facing events (assignment / public_comment / user_reply / status_change / priority_change)
 *   notify the assigned IT agent.
 * - Requester-facing events (awaiting_user / resolved / closed / cancelled) notify the requester,
 *   resolved through the payload email until the user directory is wired.
 */
export function resolveRecipients(
  ticket: Ticket,
  event: TicketNotificationEvent,
  payload: NotificationPayload,
  deps: { recipients?: string[]; opsEmail?: string } = {},
): string[] {
  const explicit = (deps.recipients ?? []).filter(
    (recipient) => typeof recipient === "string" && (recipient as string).trim().length > 0,
  );
  if (explicit.length > 0) {
    return explicit;
  }

  switch (event) {
    case "ticket_created":
      // Design decision #3: notification recipient is the ops inbox, sender is the ops/IT address.
      return [deps.opsEmail ?? DEFAULT_OPS_EMAIL];
    case "assignment":
    case "public_comment":
    case "user_reply":
    case "status_change":
    case "priority_change": {
      const agentRef = payload.assigneeEmail ?? ticket.penanggungJawab ?? payload.assignee ?? null;
      return agentRef ? [agentRef] : [];
    }
    case "awaiting_user":
    case "resolved":
    case "closed":
    case "cancelled": {
      const recipient = payload.recipientEmail ?? null;
      return recipient ? [recipient] : [];
    }
    default:
      // Exhausted via the NOTIFICATION_EVENTS union; defensive no-op for unknown events.
      return [];
  }
}

/**
 * Default email sender used when no sender is injected: reports an unconfigured
 * email channel instead of throwing, so notification failures stay recorded (NFR-005).
 */
const defaultEmailSender: EmailSender = {
  sendEmail: async () => ({
    delivered: false,
    error: "Channel email belum dikonfigurasi. SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS belum diisi.",
  }),
};

/**
 * Sends the notification email for a ticket event (initial channel: email; design decision #3).
 *
 * Flow: resolve recipients -> render Bahasa Indonesia message -> send via injected email
 * sender -> collect failures -> return NotificationResult. Email failures are recorded on the
 * result (NFR-005) and never thrown, so ticket persistence is never blocked by delivery.
 *
 * Internal notes never reach this fan-out (excluded events short-circuit before sending) and
 * are reported with an explicit skip outcome instead of a delivered=true success.
 */
export async function notify(
  ticket: Ticket,
  event: TicketNotificationEvent,
  payload: NotificationPayload,
  deps: NotifyDeps = {},
): Promise<NotificationResult> {
  if (!isNotificationEvent(event)) {
    // Internal notes and other excluded events never trigger notifications (NFR-002 / AC-008).
    // Report an explicit skip (delivered=false) rather than a false success.
    return { event, recipients: [], delivered: false, failures: [] };
  }

  const sender = deps.emailSender ?? defaultEmailSender;
  const recipients = resolveRecipients(ticket, event, payload, deps);
  const rendered = renderNotification(ticket, event, payload, deps.now);
  const failures: NotificationFailure[] = [];

  for (const recipient of recipients) {
    try {
      const delivery = await sender.sendEmail({
        to: recipient,
        subject: rendered.subject,
        body: rendered.body,
      });
      if (delivery?.delivered !== true) {
        failures.push({ recipient, error: delivery?.error ?? "Email tidak dapat dikirim." });
      }
    } catch (error) {
      failures.push({
        recipient,
        error: error instanceof Error ? error.message : "Email tidak dapat dikirim.",
      });
    }
  }

  // Delivered reflects actual sends: true only when at least one recipient resolved
  // and none of the sends failed. No resolved recipients -> not delivered (skip path),
  // never a false success from merely checking for an absence of failures.
  const delivered = recipients.length > 0 && failures.length === 0;

  return { event, recipients, delivered, failures };
}
