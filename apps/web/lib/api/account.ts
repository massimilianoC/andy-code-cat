import { call } from "./call";
import type { AccountHubDto, SessionsRevokedDto, UpdateMyAccountInput } from "@andy-code-cat/contracts";

export type { AccountHubDto, SessionsRevokedDto, UpdateMyAccountInput };

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** The caller's Account Hub: their account project (created on first call) and profile. */
export function getMyAccount(token: string): Promise<{ account: AccountHubDto }> {
    return call<{ account: AccountHubDto }>("GET", "/v1/users/me/account", undefined, bearer(token));
}

export function updateMyAccount(token: string, input: UpdateMyAccountInput): Promise<{ account: AccountHubDto }> {
    return call<{ account: AccountHubDto }>("PATCH", "/v1/users/me/account", input, bearer(token));
}

/** "Esci da tutti i dispositivi": every session of the caller ends, this one included. */
export function revokeMySessions(token: string): Promise<SessionsRevokedDto> {
    return call<SessionsRevokedDto>("POST", "/v1/users/me/sessions/revoke", {}, bearer(token));
}

/** Superadmin: any account's Hub (403 for anyone else). */
export function getAdminAccount(token: string, userId: string): Promise<{ account: AccountHubDto }> {
    return call<{ account: AccountHubDto }>("GET", `/v1/admin/users/${encodeURIComponent(userId)}/account`, undefined, bearer(token));
}

/** Superadmin: every session of that account ends. */
export function revokeAccountSessions(token: string, userId: string): Promise<SessionsRevokedDto> {
    return call<SessionsRevokedDto>("POST", `/v1/admin/users/${encodeURIComponent(userId)}/sessions/revoke`, {}, bearer(token));
}
