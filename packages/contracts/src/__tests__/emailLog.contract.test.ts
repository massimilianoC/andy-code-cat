import { describe, expect, it } from "vitest";
import {
    DEFAULT_EMAIL_DAILY_CAP,
    EMAIL_PRIORITIES,
    EMAIL_STATUSES,
    EMAIL_TYPE_PRIORITY,
    EMAIL_TYPES,
    emailLogSearchSchema,
    emailSendingSettingsSchema,
} from "../emailLog";
import { setPlatformConfigSchema } from "../admin";

describe("e-mail kinds and priorities", () => {
    it("maps every kind to a known priority, and nothing else", () => {
        for (const type of EMAIL_TYPES) {
            expect(EMAIL_PRIORITIES, `kind ${type} has no priority`).toContain(EMAIL_TYPE_PRIORITY[type]);
        }
        expect(Object.keys(EMAIL_TYPE_PRIORITY).sort()).toEqual([...EMAIL_TYPES].sort());
    });

    it("keeps the agreed priority of the existing kinds", () => {
        expect(EMAIL_TYPE_PRIORITY).toEqual({
            form_owner_notice: "transactional",
            cost_statement_closed: "bulk",
            account_verify_email: "critical",
            account_signup_existing: "critical",
            account_password_reset: "critical",
            account_password_changed: "critical",
        });
    });

    it("searches the log by every status, `expired` included (a token mail past its token)", () => {
        for (const status of EMAIL_STATUSES) expect(emailLogSearchSchema.parse({ status }).status).toBe(status);
        expect(EMAIL_STATUSES).toContain("expired");
        expect(() => emailLogSearchSchema.parse({ status: "bounced" })).toThrow();
    });

    it("searches the log by any known kind only", () => {
        for (const type of EMAIL_TYPES) expect(emailLogSearchSchema.parse({ type }).type).toBe(type);
        expect(() => emailLogSearchSchema.parse({ type: "newsletter" })).toThrow();
    });
});

describe("daily cap setting", () => {
    it("accepts 0 (the default) and positive integers, refuses the rest", () => {
        expect(DEFAULT_EMAIL_DAILY_CAP).toBe(90);
        expect(emailSendingSettingsSchema.parse({ dailyCap: 0 })).toEqual({ dailyCap: 0 });
        expect(emailSendingSettingsSchema.parse({ dailyCap: 60 })).toEqual({ dailyCap: 60 });
        expect(() => emailSendingSettingsSchema.parse({ dailyCap: -1 })).toThrow();
        expect(() => emailSendingSettingsSchema.parse({ dailyCap: 2.5 })).toThrow();
        expect(() => emailSendingSettingsSchema.parse({ dailyCap: 100_001 })).toThrow();
    });

    it("travels in the admin config patch as `email`", () => {
        expect(setPlatformConfigSchema.parse({ email: { dailyCap: 80 } }).email).toEqual({ dailyCap: 80 });
        expect(() => setPlatformConfigSchema.parse({ email: { dailyCap: 80, reserve: 5 } })).toThrow();
    });
});
