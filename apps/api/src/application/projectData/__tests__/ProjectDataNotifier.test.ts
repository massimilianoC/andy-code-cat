import { describe, expect, it } from "vitest";
import { DATA_NOTIFICATION_COALESCE_MS, ProjectDataNotifier, resolveProjectNotificationSettings } from "../ProjectDataNotifier";
import type { SystemNotificationRepository } from "../../../domain/repositories/SystemNotificationRepository";

type CoalesceArgs = Parameters<SystemNotificationRepository["coalesce"]>;

function recorder() {
    const calls: CoalesceArgs[] = [];
    const notifications = {
        coalesce: async (...args: CoalesceArgs) => {
            calls.push(args);
            return {} as never;
        },
    };
    return { calls, notifications };
}

const now = new Date("2026-12-01T10:00:00.000Z");
const event = {
    ownerUserId: "owner-1",
    projectId: "p-1",
    projectName: "Forno",
    formId: "contatti",
    formTitle: "Contatti",
    submissionId: "sub-1",
    ownerEmail: "owner@example.com",
    values: [
        { label: "Nome", type: "text", value: "Ada" },
        { label: "E-mail", type: "email", value: "ada@example.com" },
        { label: "Messaggio", type: "textarea", value: "Una torta\nper sabato" },
        { label: "Origine", type: "hidden_context", value: "home" },
    ],
};

function emailRecorder(outcome: "queued" | "duplicate" | "capped" = "queued") {
    const queued: unknown[] = [];
    return { queued, email: { appBaseUrl: "https://andy.example.test:8443/", queue: { enqueue: async (item: unknown) => { queued.push(item); return outcome; } } } };
}

describe("ProjectDataNotifier", () => {
    it("adds a submission to the form's unread notification of the last 10 minutes", async () => {
        const { calls, notifications } = recorder();
        await new ProjectDataNotifier({ notifications, now: () => now }).formSubmission(event);
        expect(calls).toHaveLength(1);
        const [key, since, input, text] = calls[0]!;
        expect(key).toEqual({ userId: "owner-1", projectId: "p-1", sourceEventType: "form_submission_received", key: "contatti" });
        expect(since.getTime()).toBe(now.getTime() - DATA_NOTIFICATION_COALESCE_MS);
        expect(input).toMatchObject({ audience: "user", domain: "data", metadata: { workspacePath: "/workspace/p-1?hub=dati.moduli" } });
        expect(text(1).title).toBe("Nuovo invio: Contatti");
        expect(text(3).title).toBe("3 nuovi invii: Contatti");
    });

    it("never puts submitted values in the notification", async () => {
        const { calls, notifications } = recorder();
        await new ProjectDataNotifier({ notifications, now: () => now }).formSubmission(event);
        const [, , input, text] = calls[0]!;
        expect(JSON.stringify({ input, words: text(2) })).not.toMatch(/fields|@/);
    });

    it("stays silent when the owner turned in-app notices off for forms", async () => {
        const { calls, notifications } = recorder();
        await new ProjectDataNotifier({ notifications, now: () => now }).formSubmission({
            ...event,
            settings: { formSubmissions: { inApp: false, email: true } },
        });
        expect(calls).toHaveLength(0);
    });

    it("defaults to in-app and e-mail on for forms", () => {
        expect(resolveProjectNotificationSettings(undefined)).toEqual({ formSubmissions: { inApp: true, email: true } });
    });

    it("queues one e-mail per submission for the owner, with the values and Reply-To the visitor", async () => {
        const { calls, notifications } = recorder();
        const { queued, email } = emailRecorder();
        await new ProjectDataNotifier({ notifications, email, now: () => now }).formSubmission(event);
        expect(calls).toHaveLength(1);
        expect(queued).toHaveLength(1);
        const item = queued[0] as { idempotencyKey: string; message: { to: string; replyTo?: string; subject: string; text: string } };
        expect(item.idempotencyKey).toBe("form-submission:sub-1");
        expect(item.message.to).toBe("owner@example.com");
        expect(item.message.replyTo).toBe("ada@example.com");
        expect(item.message.subject).toBe("Nuovo invio: Contatti — Forno");
        expect(item.message.text).toContain("Nome: Ada");
        expect(item.message.text).toContain("Messaggio:\nUna torta\nper sabato");
        expect(item.message.text).not.toContain("home");
        expect(item.message.text).toContain("https://andy.example.test:8443/workspace/p-1?hub=dati.moduli");
    });

    it("sends no e-mail when the owner turned it off, when mail is disabled, or without an owner address", async () => {
        const { notifications } = recorder();
        const off = emailRecorder();
        await new ProjectDataNotifier({ notifications, email: off.email }).formSubmission({ ...event, settings: { formSubmissions: { inApp: true, email: false } } });
        expect(off.queued).toHaveLength(0);
        await new ProjectDataNotifier({ notifications }).formSubmission(event);
        const noAddress = emailRecorder();
        await new ProjectDataNotifier({ notifications, email: noAddress.email }).formSubmission({ ...event, ownerEmail: undefined });
        expect(noAddress.queued).toHaveLength(0);
    });
});
