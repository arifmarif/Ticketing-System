import { describe, it, expect, vi } from "vitest";
import {
  NOTIFICATION_EVENTS,
  isNotificationEvent,
  notify,
  renderNotification,
  resolveRecipients,
  buildTicketUrl,
  DEFAULT_OPS_EMAIL,
  type EmailSender,
  type NotificationPayload,
  type Ticket,
  type TicketNotificationEvent,
} from "../../src/notifications/notifications";

const opsEmail = "ops@example.com";
const agentEmail = "agent@example.com";
const requesterEmail = "pengguna@example.com";

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  const now = new Date("2026-11-28T09:00:00Z");
  return {
    nomorTiket: "IT-2026-00001",
    judul: "Printer error",
    deskripsi: "Kertas tidak masuk kereta",
    kategori: "Printer",
    status: "Baru",
    dampak: null,
    urgensiAwal: "Mendesak",
    urgensiTriage: null,
    prioritas: "Belum ditentukan",
    lokasi: null,
    penanggungJawab: null,
    createdBy: "user-requester-a",
    createdAt: now,
    updatedAt: now,
    firstAssignedAt: null,
    resolvedAt: null,
    closedAt: null,
    tenggat: null,
    cancelledReason: null,
    reopenReason: null,
    duplicateOfTicketId: null,
    designOutputType: null,
    designPurpose: null,
    designSizeFormat: null,
    designFinalText: null,
    designMaterials: null,
    designBriefStatus: null,
    designDraftVersion: null,
    ...overrides,
  };
}

function stubEmailSender(delivery: { delivered: boolean; error?: string | null } = { delivered: true }) {
  const sendEmail = vi.fn(async () => delivery);
  const sender = { sendEmail } as unknown as EmailSender;
  return { sender, sendEmail };
}

describe("notifications and email failure handling", () => {
  describe("NOTIFICATION_EVENTS", () => {
    it("exposes the initial notification events", () => {
      expect(NOTIFICATION_EVENTS).toHaveLength(10);
      expect(NOTIFICATION_EVENTS).toEqual(
        expect.arrayContaining([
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
        ]),
      );
    });
  });

  describe("isNotificationEvent", () => {
    it("accepts the initial notification events", () => {
      for (const event of NOTIFICATION_EVENTS) {
        expect(isNotificationEvent(event)).toBe(true);
      }
    });

    it("rejects internal notes and unknown events", () => {
      expect(isNotificationEvent("internal_note")).toBe(false);
      expect(isNotificationEvent("design_revision")).toBe(false);
      expect(isNotificationEvent("")).toBe(false);
    });
  });

  describe("notify", () => {
    it("sends a ticket_created email to the ops recipient and reports delivery", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      const result = await notify(
        makeTicket(),
        "ticket_created",
        { actorId: "user-requester-a", actorName: "pelayan" },
        { emailSender: sender, opsEmail },
      );

      expect(result.delivered).toBe(true);
      expect(result.failures).toEqual([]);
      expect(result.recipients).toEqual([opsEmail]);
      expect(result.event).toBe("ticket_created");
      expect(sendEmail).toHaveBeenCalledTimes(1);

      const message = vi.mocked(sendEmail).mock.calls[0]?.[0];
      expect(message).toMatchObject({ to: opsEmail });
      expect(message?.subject).toContain("IT-2026-00001");
    });

    it("renders the notification email in Bahasa Indonesia", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      await notify(makeTicket(), "ticket_created", { actorId: "user-requester-a", actorName: "pelayan" }, {
        emailSender: sender,
        opsEmail,
      });

      const message = vi.mocked(sendEmail).mock.calls[0]?.[0];
      expect(message?.subject).toMatch(/Tiket/i);
      expect(message?.body).toContain("Nomor tiket");
      expect(message?.body).toContain("IT-2026-00001");
      expect(message?.body).toContain("Judul");
    });

    it("includes the login-required ticket link with ticket number, summary, and relevant status (design §11.2 / PRD §11.2)", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      const ticket = makeTicket();
      const rendered = renderNotification(
        ticket,
        "status_change",
        { from: "Baru", to: "Sedang dikerjakan", actorName: "Petugas IT" },
        new Date("2026-11-28T09:00:00Z"),
      );

      const ticketUrl = buildTicketUrl(ticket.nomorTiket);
      expect(ticketUrl).toBe(`http://localhost:3000/tickets/${ticket.nomorTiket}`);

      // Notification content carries: ticket number, summary, relevant status, and login-required link.
      expect(rendered.subject).toContain(ticket.nomorTiket);
      expect(rendered.body).toContain(`Nomor tiket: ${ticket.nomorTiket}`);
      expect(rendered.body).toContain(`Judul: ${ticket.judul}`);
      expect(rendered.body).toContain(`Status: ${ticket.status}`);
      expect(rendered.body).toContain(`Link tiket (memerlukan login): ${ticketUrl}`);
      expect(rendered.body).toContain(`/tickets/${ticket.nomorTiket}`);
      expect(rendered.body).toContain("Status setelah: Sedang dikerjakan");

      const result = await notify(ticket, "status_change", { from: "Baru", to: "Sedang dikerjakan", actorName: "Petugas IT" }, {
        emailSender: sender,
        recipients: [agentEmail],
      });
      expect(result.delivered).toBe(true);

      const message = vi.mocked(sendEmail).mock.calls[0]?.[0];
      expect(message?.body).toContain(`Link tiket (memerlukan login): ${ticketUrl}`);
      expect(message?.body).toContain(ticket.nomorTiket);
      expect(message?.body).toContain("Status");
    });

    it("returns a delivered result when every recipient email succeeds", async () => {
      const { sender } = stubEmailSender({ delivered: true });
      const result = await notify(makeTicket(), "assignment", { assignee: "user-it-agent" }, {
        emailSender: sender,
        recipients: [agentEmail],
      });

      expect(result.delivered).toBe(true);
      expect(result.failures).toEqual([]);
      expect(result.recipients).toEqual([agentEmail]);
    });

    it("records an email delivery failure instead of throwing (NFR-005)", async () => {
      const { sender } = stubEmailSender({ delivered: false, error: "SMTP unreachable" });
      const result = await notify(
        makeTicket(),
        "ticket_created",
        { actorId: "user-requester-a", actorName: "pelayan" },
        { emailSender: sender, opsEmail },
      );

      expect(result.delivered).toBe(false);
      expect(result.failures).toEqual([{ recipient: opsEmail, error: "SMTP unreachable" }]);
    });

    it("records a thrown email error as a failure instead of rejecting (NFR-005)", async () => {
      const sendEmail = vi.fn(async () => {
        throw new Error("SMTP connection refused");
      });
      const sender = { sendEmail } as unknown as EmailSender;

      const result = await notify(makeTicket(), "ticket_created", { actorId: "user-requester-a" }, {
        emailSender: sender,
        opsEmail,
      });

      expect(result.delivered).toBe(false);
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0]?.recipient).toBe(opsEmail);
      expect(result.failures[0]?.error).toContain("SMTP connection refused");
    });

    it("does not send notifications for internal notes and sends nothing", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      const result = await notify(
        makeTicket(),
        "internal_note" as TicketNotificationEvent,
        { actorId: "user-it-agent", body: "Catatan internal: cek driver printer" },
        { emailSender: sender },
      );

      expect(sendEmail).not.toHaveBeenCalled();
      expect(result.recipients).toEqual([]);
      expect(result.failures).toEqual([]);
      expect(result.delivered).toBe(false);
    });

    it("reports not delivered when no recipient could be resolved (no false success)", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      // user_reply resolves the assigned agent; unassigned ticket -> no recipients.
      const result = await notify(makeTicket(), "user_reply", { body: "Pengguna membalas" }, {
        emailSender: sender,
      });

      expect(result.recipients).toEqual([]);
      expect(result.delivered).toBe(false);
      expect(result.failures).toEqual([]);
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it("resolves the assigned agent as recipient for assignment notifications", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      const ticket = makeTicket({ penanggungJawab: agentEmail });

      const result = await notify(ticket, "assignment", { assignee: "user-it-agent" }, { emailSender: sender });

      expect(result.recipients).toEqual([agentEmail]);
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: agentEmail }));
      expect(result.delivered).toBe(true);
    });

    it("notifies the requester for requester-facing resolution events", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      const result = await notify(makeTicket(), "resolved", { recipientEmail: requesterEmail }, {
        emailSender: sender,
      });

      expect(result.recipients).toEqual([requesterEmail]);
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: requesterEmail }));
      expect(result.delivered).toBe(true);
    });

    it("sends one email per recipient when multiple recipients are resolved", async () => {
      const { sender, sendEmail } = stubEmailSender({ delivered: true });
      const result = await notify(makeTicket(), "public_comment", { body: "Ini komentar publik" }, {
        emailSender: sender,
        recipients: [agentEmail, opsEmail],
      });

      expect(result.recipients).toEqual([agentEmail, opsEmail]);
      expect(sendEmail).toHaveBeenCalledTimes(2);
      expect(sendEmail).toHaveBeenNthCalledWith(1, expect.objectContaining({ to: agentEmail }));
      expect(sendEmail).toHaveBeenNthCalledWith(2, expect.objectContaining({ to: opsEmail }));
      expect(result.delivered).toBe(true);
    });
  });

  describe("resolveRecipients", () => {
    it("resolves the ops recipient for ticket_created", () => {
      expect(resolveRecipients(makeTicket(), "ticket_created", {}, { opsEmail })).toEqual([opsEmail]);
      expect(resolveRecipients(makeTicket(), "ticket_created", {})).toEqual([DEFAULT_OPS_EMAIL]);
    });

    it("resolves the assigned agent for staff-facing events", () => {
      expect(resolveRecipients(makeTicket({ penanggungJawab: agentEmail }), "status_change", {
        from: "Baru",
        to: "Sedang dikerjakan",
      })).toEqual([agentEmail]);
      expect(resolveRecipients(makeTicket(), "assignment", { assigneeEmail: agentEmail })).toEqual([agentEmail]);
    });

    it("resolves the requester for awaiting_user and resolution events", () => {
      expect(resolveRecipients(makeTicket(), "awaiting_user", { recipientEmail: requesterEmail })).toEqual([requesterEmail]);
      expect(resolveRecipients(makeTicket(), "closed", { recipientEmail: requesterEmail })).toEqual([requesterEmail]);
    });

    it("returns no recipients when none can be resolved", () => {
      expect(resolveRecipients(makeTicket(), "user_reply", {})).toEqual([]);
    });
  });

  describe("renderNotification", () => {
    it("renders subject and body with the ticket number and status change detail", () => {
      const rendered = renderNotification(
        makeTicket(),
        "status_change",
        { from: "Baru", to: "Sedang dikerjakan", actorName: "Petugas IT" },
        new Date("2026-11-28T09:00:00Z"),
      );

      expect(rendered.subject).toContain("IT-2026-00001");
      expect(rendered.subject).toContain("Perubahan Status Tiket");
      expect(rendered.body).toContain("IT-2026-00001");
      expect(rendered.body).toContain("Status setelah: Sedang dikerjakan");
      expect(rendered.body).toContain("Status sebelumnya: Baru");
      expect(rendered.body).toContain("Petugas IT");
    });
  });
});
