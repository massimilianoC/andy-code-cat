/**
 * The account e-mails (SERVICE_PLANS_AND_PAYMENTS.md §2.1–2.3): critical kinds, links on the app
 * origin with the token in the fragment, a secret expiry on the mails that carry a token, the
 * "someone tried to register" notice at most once a day, nothing at all without a mail transport.
 */
import { describe, expect, it, vi } from "vitest";
import { EMAIL_TYPE_PRIORITY } from "@andy-code-cat/contracts";
import type { NewEmailOutboxItem } from "../../../domain/email/Email";
import { AccountEmails, SIGNUP_EXISTING_NOTICE_WINDOW_MS, accountLink } from "../AccountEmails";

vi.mock("../../../config", () => ({ env: {} }));
import { accountAppOrigin } from "../../../composition/composeAccount";

const now = new Date("2026-12-09T10:00:00.000Z");
const user = { id: "u1", email: "ada@example.test", firstName: "Ada" };
const TOKEN = "A".repeat(43);

function setup(options: { queue?: boolean; recentNotices?: number } = {}) {
    const queued: NewEmailOutboxItem[] = [];
    const issue = vi.fn(async (_account: { id: string; email: string }, purpose: "verify_email" | "password_reset") => ({
        token: TOKEN,
        id: `tok-${purpose}`,
        expiresAt: new Date(now.getTime() + (purpose === "verify_email" ? 86_400_000 : 1_800_000)),
    }));
    const countForOwnerSince = vi.fn(async () => options.recentNotices ?? 0);
    const emails = new AccountEmails({
        queue: options.queue === false ? undefined : { enqueue: async (item) => { queued.push(item); return "queued"; } },
        outbox: { countForOwnerSince },
        tokens: { issue },
        appOrigin: "https://app.example.test/",
        now: () => now,
    });
    return { emails, queued, issue, countForOwnerSince };
}

describe("AccountEmails", () => {
    it("queues the verification link on the app origin with the token in the fragment, as a critical mail carrying a secret", async () => {
        const { emails, queued } = setup();
        expect(await emails.sendVerification(user)).toBe(true);
        const [item] = queued;
        expect(item!.type).toBe("account_verify_email");
        expect(EMAIL_TYPE_PRIORITY[item!.type]).toBe("critical");
        expect(item!.secretExpiresAt).toEqual(new Date(now.getTime() + 86_400_000));
        expect(item!.message.to).toBe("ada@example.test");
        expect(item!.message.text).toContain(`https://app.example.test/register/verify#t=${TOKEN}`);
        expect(item!.message.text).not.toMatch(/[?&]t=/);
        // The idempotency key (kept in the log) names the stored token record, never the token.
        expect(item!.idempotencyKey).toBe("account-verify-email:tok-verify_email");
        expect(item!.idempotencyKey).not.toContain(TOKEN);
    });

    it("queues the reset link the same way, under /login/reset", async () => {
        const { emails, queued } = setup();
        await emails.sendPasswordReset(user);
        expect(queued[0]!.type).toBe("account_password_reset");
        expect(EMAIL_TYPE_PRIORITY.account_password_reset).toBe("critical");
        expect(queued[0]!.secretExpiresAt).toEqual(new Date(now.getTime() + 1_800_000));
        expect(queued[0]!.message.text).toContain(`https://app.example.test/login/reset#t=${TOKEN}`);
        expect(queued[0]!.idempotencyKey).not.toContain(TOKEN);
    });

    it("sends 'someone tried to register' with the sign-in and reset pages, at most once a day", async () => {
        const fresh = setup();
        await fresh.emails.sendSignupExisting(user);
        expect(fresh.queued[0]!.type).toBe("account_signup_existing");
        expect(EMAIL_TYPE_PRIORITY.account_signup_existing).toBe("critical");
        expect(fresh.queued[0]!.secretExpiresAt).toBeUndefined();
        expect(fresh.queued[0]!.message.text).toContain("https://app.example.test/login");
        expect(fresh.queued[0]!.message.text).toContain("https://app.example.test/login/forgot");
        expect(fresh.countForOwnerSince).toHaveBeenCalledWith("account_signup_existing", "u1", new Date(now.getTime() - SIGNUP_EXISTING_NOTICE_WINDOW_MS));

        const recent = setup({ recentNotices: 1 });
        expect(await recent.emails.sendSignupExisting(user)).toBe(false);
        expect(recent.queued).toEqual([]);
    });

    it("notifies a changed password as a critical mail without a secret", async () => {
        const { emails, queued } = setup();
        await emails.sendPasswordChanged(user, now);
        expect(queued[0]!.type).toBe("account_password_changed");
        expect(EMAIL_TYPE_PRIORITY.account_password_changed).toBe("critical");
        expect(queued[0]!.secretExpiresAt).toBeUndefined();
        expect(queued[0]!.message.text).toContain("https://app.example.test/login/forgot");
    });

    it("issues no token and queues nothing without a mail transport", async () => {
        const { emails, issue } = setup({ queue: false });
        expect(emails.enabled).toBe(false);
        expect(await emails.sendVerification(user)).toBe(false);
        expect(await emails.sendPasswordReset(user)).toBe(false);
        expect(issue).not.toHaveBeenCalled();
    });
});

describe("account links", () => {
    it("put the token in the fragment and nothing else", () => {
        expect(accountLink("https://app.example.test", "/register/verify", "abc")).toBe("https://app.example.test/register/verify#t=abc");
        expect(accountLink("https://app.example.test/", "/login")).toBe("https://app.example.test/login");
    });

    it("go to the web app: the https app origin, else the http one, else the public API base", () => {
        expect(accountAppOrigin("https://app.example.test, https://other.example.test", "https://api.example.test")).toBe("https://app.example.test");
        expect(accountAppOrigin("http://localhost", "http://localhost")).toBe("http://localhost");
        expect(accountAppOrigin("*", "http://localhost:4000/")).toBe("http://localhost:4000");
    });
});
