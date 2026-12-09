import type { PlatformConfigRepository } from "../../domain/repositories/PlatformConfigRepository";

/** Whether an unverified account may sign in. */
export interface EmailVerificationPolicy {
    isRequired(): Promise<boolean>;
}

/**
 * Value of `PlatformConfig.emailVerificationRequired` when the platform has no stored setting:
 * a new installation requires verification (SERVICE_PLANS_AND_PAYMENTS.md §2.2, §9 decision 9).
 */
export const EMAIL_VERIFICATION_REQUIRED_DEFAULT = true;

/**
 * `PlatformConfig.emailVerificationRequired` is the switch (superadmin, Admin → Configurazione).
 * `AUTH_BYPASS_EMAIL_VERIFICATION=true` is an explicit development override that turns the check off
 * whatever the setting says (and marks new accounts verified); production warns when it is set.
 */
export function platformEmailVerificationPolicy(deps: {
    config: Pick<PlatformConfigRepository, "get">;
    devBypass: boolean;
}): EmailVerificationPolicy {
    return {
        async isRequired() {
            if (deps.devBypass) return false;
            const config = await deps.config.get();
            return config?.emailVerificationRequired ?? EMAIL_VERIFICATION_REQUIRED_DEFAULT;
        },
    };
}

/** A policy from the development override alone (unit tests and callers without the config). */
export function bypassOnlyEmailVerificationPolicy(devBypass: boolean): EmailVerificationPolicy {
    return { isRequired: async () => !devBypass };
}
