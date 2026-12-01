/**
 * Forms are active as soon as a version declares one (owner decision 2026-11-30): when a project
 * has no form settings yet, the platform enables capture — submissions stored for the owner, shown
 * in the data panel — with the owner of the account as data controller. The owner accepted the
 * platform terms at registration and can change everything in the form settings afterwards.
 */
import { projectFormSettingsSchema } from "@andy-code-cat/contracts";
import type { ProjectFormSettings } from "../../domain/entities/Project";

/** Version of the platform's privacy page for forms (apps/web/app/privacy/moduli). Any `platform-forms-*` is the platform's. */
export const PLATFORM_FORMS_PRIVACY_VERSION = "platform-forms-2026-12-01";
export const PLATFORM_FORMS_PRIVACY_PATH = "/privacy/moduli";

export interface FormSettingsOwner {
    email: string;
    firstName?: string;
    lastName?: string;
}

/**
 * True when the form uses the platform's policy (the default), not one the owner wrote: the form
 * then links the site's own policy page (siteLegal.ts) and names nobody (owner, 2026-12-01).
 */
export function usesPlatformPrivacyNotice(notice: { url: string; version: string }): boolean {
    if (notice.version.startsWith("platform-forms-")) return true;
    try {
        return new URL(notice.url).pathname.replace(/\/+$/, "") === PLATFORM_FORMS_PRIVACY_PATH;
    } catch {
        return false;
    }
}

/** The first https origin of the app (CORS_ORIGIN), where the platform privacy page lives. */
export function appHttpsOrigin(corsOrigin: string): string | null {
    return corsOrigin.split(",").map((origin) => origin.trim().replace(/\/+$/, "")).find((origin) => origin.startsWith("https://")) ?? null;
}

/** Null when no valid settings can be built (no https app origin): the caller says so, never guesses. */
export function defaultFormSettingsFor(owner: FormSettingsOwner, appOrigin: string | null): ProjectFormSettings | null {
    if (!appOrigin) return null;
    const name = [owner.firstName, owner.lastName].filter(Boolean).join(" ").trim();
    const candidate = {
        enabled: true,
        mode: "capture" as const,
        privacyNotice: {
            version: PLATFORM_FORMS_PRIVACY_VERSION,
            url: `${appOrigin}${PLATFORM_FORMS_PRIVACY_PATH}`,
            controllerName: (name || owner.email).slice(0, 160),
            contactEmail: owner.email,
        },
    };
    const parsed = projectFormSettingsSchema.safeParse(candidate);
    return parsed.success ? parsed.data as ProjectFormSettings : null;
}
