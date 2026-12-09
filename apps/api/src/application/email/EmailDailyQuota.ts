import { EMAIL_DAILY_CAP_TIME_ZONE, type EmailDailyQuotaDto, type EmailSendingSettingsDto } from "@andy-code-cat/contracts";
import type { EmailDailySendRepository } from "../../domain/repositories/EmailDailySendRepository";
import type { EmailOutboxRepository } from "../../domain/repositories/EmailOutboxRepository";
import { emailCapDay, emailDailyLimits, nextEmailCapDayStart } from "./emailDailyCap";

/** Superadmin view of today's outgoing e-mail against the daily cap, and what waits in the queue. */
export class EmailDailyQuota {
    constructor(private readonly deps: {
        outbox: Pick<EmailOutboxRepository, "waitingByPriority">;
        dailySends: Pick<EmailDailySendRepository, "get">;
        settings: () => Promise<EmailSendingSettingsDto>;
        now?: () => Date;
    }) { }

    async read(): Promise<EmailDailyQuotaDto> {
        const now = this.deps.now?.() ?? new Date();
        const day = emailCapDay(now);
        const [settings, sends, queued] = await Promise.all([
            this.deps.settings(),
            this.deps.dailySends.get(day),
            this.deps.outbox.waitingByPriority(),
        ]);
        return {
            day,
            timeZone: EMAIL_DAILY_CAP_TIME_ZONE,
            cap: settings.dailyCap,
            capSource: settings.source,
            limits: emailDailyLimits(settings.dailyCap),
            sent: { total: sends.total, ...sends.byPriority },
            queued,
            criticalHeld: sends.criticalHeld,
            ...(sends.criticalHeldAt ? { criticalHeldAt: sends.criticalHeldAt.toISOString() } : {}),
            resetsAt: nextEmailCapDayStart(now).toISOString(),
        };
    }
}
