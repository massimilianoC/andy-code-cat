import {
    DEFAULT_EMAIL_DAILY_CAP,
    EMAIL_DAILY_CAP_TIME_ZONE,
    EMAIL_PRIORITIES,
    type EmailPriority,
    type EmailSendingSettingsDto,
} from "@andy-code-cat/contracts";
import type { PlatformConfig } from "../../domain/entities/PlatformConfig";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";

/**
 * The daily cap of outgoing e-mail (PROJECT_HUB_SPEC.md §6.1), as pure functions.
 *
 * The mailbox's provider refuses messages past a daily allowance. The platform stops below it
 * (default 90) and keeps the last slots for the more important kinds: bulk stops first, then
 * transactional, and the final reserve belongs to critical mail only. What does not fit stays
 * queued and goes out from the next Europe/Rome day, highest priority first, oldest first.
 */

/** Slots each tier keeps back from the tier below it: 20, or a quarter of a small cap. */
export function emailTierReserve(cap: number): number {
    return Math.min(20, Math.floor(cap / 4));
}

/** A priority may be handed to the transport while the day's total is below its limit. */
export function emailDailyLimits(cap: number): Record<EmailPriority, number> {
    const reserve = emailTierReserve(cap);
    return { critical: cap, transactional: cap - reserve, bulk: cap - 2 * reserve };
}

/** The priorities that may still go out today, highest first (always a prefix of EMAIL_PRIORITIES). */
export function sendablePriorities(sentToday: number, limits: Record<EmailPriority, number>): EmailPriority[] {
    return EMAIL_PRIORITIES.filter((priority) => sentToday < limits[priority]);
}

/** The superadmin's cap (PlatformConfig.email.dailyCap); absent or 0 is the default. */
export function resolveEmailSendingSettings(config: Pick<PlatformConfig, "email"> | null | undefined): EmailSendingSettingsDto {
    const saved = config?.email?.dailyCap;
    return typeof saved === "number" && saved > 0
        ? { dailyCap: saved, source: "config" }
        : { dailyCap: DEFAULT_EMAIL_DAILY_CAP, source: "default" };
}

/** Read at every tick, so a superadmin's change applies without a restart. */
export function emailSendingSettingsReader(repository: Pick<PlatformConfigRepository, "get">): () => Promise<EmailSendingSettingsDto> {
    return async () => resolveEmailSendingSettings(await repository.get());
}

// ── The day ──────────────────────────────────────────────────────────────────────────────────────

const zoneParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: EMAIL_DAILY_CAP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
});

function wallClock(at: Date): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
    const parts: Record<string, number> = {};
    for (const part of zoneParts.formatToParts(at)) {
        if (part.type !== "literal") parts[part.type] = Number(part.value);
    }
    return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour!, minute: parts.minute!, second: parts.second! };
}

/** The Europe/Rome calendar day of an instant, YYYY-MM-DD: the key of the day's counter. */
export function emailCapDay(at: Date): string {
    const { year, month, day } = wallClock(at);
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Offset of Europe/Rome from UTC at an instant, in ms (+1 h in winter, +2 h in summer). */
function zoneOffsetMs(at: Date): number {
    const clock = wallClock(at);
    const asUtc = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second);
    return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * The instant the next Europe/Rome day starts (the counters reset). The offset is read at UTC
 * midnight of that day, which has the same offset as the local midnight: the clocks change at
 * 01:00 UTC, never between the two.
 */
export function nextEmailCapDayStart(at: Date): Date {
    const [year, month, day] = emailCapDay(at).split("-").map(Number) as [number, number, number];
    const utcMidnight = Date.UTC(year, month - 1, day + 1);
    return new Date(utcMidnight - zoneOffsetMs(new Date(utcMidnight)));
}
