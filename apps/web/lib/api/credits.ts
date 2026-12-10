/**
 * Spend mode and service credits (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.7): superadmin
 * management of one account, and the signed-in user's own view.
 */
import type {
    AdminAccountCreditsDto,
    AdminCancelCreditRequest,
    AdminRestoreCreditRequest,
    AdminGrantCreditsRequest,
    AdminGrantCreditsResultDto,
    MyCreditsDto,
    SpendModeDto,
} from "@andy-code-cat/contracts";
import { call } from "./call";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const userPath = (userId: string) => `/v1/admin/users/${encodeURIComponent(userId)}`;

export function getAdminAccountCredits(token: string, userId: string): Promise<AdminAccountCreditsDto> {
    return call<AdminAccountCreditsDto>("GET", `${userPath(userId)}/credits`, undefined, auth(token));
}

export function adminSetSpendMode(token: string, userId: string, mode: SpendModeDto): Promise<AdminAccountCreditsDto> {
    return call<AdminAccountCreditsDto>("PATCH", `${userPath(userId)}/spend-mode`, { mode }, auth(token));
}

export function adminGrantCredits(token: string, userId: string, body: AdminGrantCreditsRequest): Promise<AdminGrantCreditsResultDto> {
    return call<AdminGrantCreditsResultDto>("POST", `${userPath(userId)}/credits`, body, auth(token));
}

/** Cancels a grant (reversible): `cycle` = the grant's cancels + 1. A repeat of the same cycle records nothing. */
export function adminCancelCredit(token: string, userId: string, grantId: string, body: AdminCancelCreditRequest): Promise<AdminGrantCreditsResultDto> {
    return call<AdminGrantCreditsResultDto>("POST", `${userPath(userId)}/credits/${encodeURIComponent(grantId)}/cancel`, body, auth(token));
}

/** Restores a cancelled grant: `cycle` = the number of the cancel it undoes (the grant's cancels). */
export function adminRestoreCredit(token: string, userId: string, grantId: string, body: AdminRestoreCreditRequest): Promise<AdminGrantCreditsResultDto> {
    return call<AdminGrantCreditsResultDto>("POST", `${userPath(userId)}/credits/${encodeURIComponent(grantId)}/restore`, body, auth(token));
}

export function getMyCredits(token: string): Promise<MyCreditsDto> {
    return call<MyCreditsDto>("GET", "/v1/users/me/credits", undefined, auth(token));
}
