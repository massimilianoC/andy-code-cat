/**
 * Wiring of the account basics (SERVICE_PLANS_AND_PAYMENTS.md §2, phase SP1): tokens, account
 * e-mails, the verification switch.
 */
import { env } from "../config";
import { AccountEmails } from "../application/auth/AccountEmails";
import { AuthTokens } from "../application/auth/AuthTokens";
import { platformEmailVerificationPolicy, type EmailVerificationPolicy } from "../application/auth/EmailVerificationPolicy";
import { appHttpsOrigin } from "../application/forms/defaultFormSettings";
import { MongoAuthTokenRepository } from "../infra/repositories/MongoAuthTokenRepository";
import { MongoEmailOutboxRepository } from "../infra/repositories/MongoEmailOutboxRepository";
import { MongoPlatformConfigRepository } from "../infra/repositories/MongoPlatformConfigRepository";
import { composeEmailQueue } from "./composeEmail";
import { AccountHub } from "../application/account/AccountHub";
import { MongoAccountProjectRepository } from "../infra/repositories/MongoAccountProjectRepository";
import { MongoSessionRepository } from "../infra/repositories/MongoSessionRepository";
import { MongoUserRepository } from "../infra/repositories/MongoUserRepository";

/**
 * Origin of the web app, where the account pages live: the first https origin of CORS_ORIGIN (as
 * the kiosk and form links), else its first http origin (local mode, http://localhost), else
 * PUBLIC_API_BASE_URL (a single-origin stack, or development with CORS_ORIGIN="*").
 */
export function accountAppOrigin(corsOrigin: string, publicApiBaseUrl: string): string {
    const https = appHttpsOrigin(corsOrigin);
    if (https) return https;
    const http = corsOrigin.split(",").map((origin) => origin.trim().replace(/\/+$/, "")).find((origin) => origin.startsWith("http://"));
    return http ?? publicApiBaseUrl.replace(/\/+$/, "");
}

export function composeAuthTokens(): AuthTokens {
    return new AuthTokens({ repository: new MongoAuthTokenRepository() });
}

export function composeAccountEmails(tokens: AuthTokens = composeAuthTokens()): AccountEmails {
    return new AccountEmails({
        queue: composeEmailQueue()?.queue,
        outbox: new MongoEmailOutboxRepository(),
        tokens,
        appOrigin: accountAppOrigin(env.CORS_ORIGIN, env.PUBLIC_API_BASE_URL),
    });
}

export function composeEmailVerificationPolicy(): EmailVerificationPolicy {
    return platformEmailVerificationPolicy({ config: new MongoPlatformConfigRepository(), devBypass: env.authBypassEmailVerification });
}

/** The Account Hub (ACCOUNT_HUB_AND_PROJECT_TREE.md AH1): the account project, the profile, the sessions. */
export function composeAccountHub(): AccountHub {
    return new AccountHub({
        users: new MongoUserRepository(),
        accountProjects: new MongoAccountProjectRepository(),
        sessions: new MongoSessionRepository(),
    });
}
