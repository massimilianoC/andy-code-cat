/**
 * Spend mode and service credits (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.7): superadmin
 * management of one account, and the signed-in user's own view.
 */
import type {
    AdminAccountCreditsDto,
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

export function getMyCredits(token: string): Promise<MyCreditsDto> {
    return call<MyCreditsDto>("GET", "/v1/users/me/credits", undefined, auth(token));
}
