import type { PlatformTermsSettings } from "@andy-code-cat/contracts";
import type { PlatformConfig } from "../../domain/entities/PlatformConfig";
import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";

/**
 * Terms acceptance at registration (SERVICE_PLANS_AND_PAYMENTS.md §2.7 point 3, §5.2).
 *
 * `enforced` is true only when the operator switched it on AND every version and URL is set: a
 * half-filled section never blocks sign-up, and the form never has to link to a page that is not
 * there. The texts are the operator's; the repository ships none.
 */
export interface PlatformTerms {
    enforced: boolean;
    termsVersion: string;
    termsUrl: string;
    privacyVersion: string;
    privacyUrl: string;
}

const OFF: PlatformTerms = { enforced: false, termsVersion: "", termsUrl: "", privacyVersion: "", privacyUrl: "" };

export function resolvePlatformTerms(config: Pick<PlatformConfig, "terms"> | null | undefined): PlatformTerms {
    const stored: Partial<PlatformTermsSettings> = config?.terms ?? {};
    const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const settings = {
        termsVersion: text(stored.termsVersion),
        termsUrl: text(stored.termsUrl),
        privacyVersion: text(stored.privacyVersion),
        privacyUrl: text(stored.privacyUrl),
    };
    const complete = Object.values(settings).every((value) => value.length > 0);
    if (stored.required !== true || !complete) return { ...OFF, ...settings };
    return { enforced: true, ...settings };
}

/** What registration asks: the terms in force now (read at every registration, so a change applies at once). */
export interface PlatformTermsPolicy {
    current(): Promise<PlatformTerms>;
}

export function platformTermsPolicy(config: Pick<PlatformConfigRepository, "get">): PlatformTermsPolicy {
    return { current: async () => resolvePlatformTerms(await config.get()) };
}

/** No acceptance asked (unit tests and callers without the config). */
export const TERMS_NOT_ENFORCED: PlatformTermsPolicy = { current: async () => OFF };
