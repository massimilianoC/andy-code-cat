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
const event = { ownerUserId: "owner-1", projectId: "p-1", projectName: "Forno", formId: "contatti", formTitle: "Contatti" };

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
});
