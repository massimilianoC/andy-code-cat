/**
 * Superadmin records (PROJECT_HUB_SPEC.md §3, §6): the outgoing e-mail log and the installation's
 * export register. Metadata only; a recipient address is searched in a POST body, never in a URL.
 */
import type { EmailDailyQuotaDto, EmailLogPageDto, EmailLogSearchInput, ProjectDataExportPageDto } from "@andy-code-cat/contracts";
import { call } from "./call";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Today's sending against the daily cap and the queue by priority (PROJECT_HUB_SPEC.md §6.1). */
export function getEmailQuota(token: string) {
    return call<EmailDailyQuotaDto>("GET", "/v1/admin/emails/quota", undefined, auth(token));
}

export function searchEmailLog(token: string, input: Partial<EmailLogSearchInput>) {
    return call<EmailLogPageDto>("POST", "/v1/admin/emails/search", input, auth(token));
}

export function retryEmail(token: string, emailId: string) {
    return call<{ requeued: boolean }>("POST", `/v1/admin/emails/${encodeURIComponent(emailId)}/retry`, {}, auth(token));
}

export function listAllDataExports(token: string, query: { limit?: number; before?: string; projectId?: string } = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
    const text = params.toString();
    return call<ProjectDataExportPageDto>("GET", `/v1/admin/data-exports${text ? `?${text}` : ""}`, undefined, auth(token));
}
