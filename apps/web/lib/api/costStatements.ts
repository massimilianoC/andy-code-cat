/**
 * Monthly cost statements (docs/specs/MONTHLY_BILLING_SPEC.md B1): the account's own months, and
 * every account's for the superadmin. Exports go through the authenticated download helper.
 */
import type { AdminCostStatementsDto, CostStatementDto, MyCostStatementsDto } from "@andy-code-cat/contracts";
import { call } from "./call";
import { downloadAuthenticatedFile, getApiBaseUrl } from "./download";

export type { AdminCostStatementsDto, CostStatementDto, MyCostStatementsDto };
export type CostStatementFormat = "csv" | "xlsx";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** API path of one month: the account's own, or (superadmin) the given account's. */
function statementPath(period: string, userId?: string): string {
    return userId
        ? `/v1/admin/cost-statements/${encodeURIComponent(userId)}/${encodeURIComponent(period)}`
        : `/v1/users/me/cost-statements/${encodeURIComponent(period)}`;
}

/** Web page of one month's report (opens in a new tab, printable). */
export function costReportHref(period: string, userId?: string): string {
    return userId ? `/dashboard/reports/costs/${period}/${userId}` : `/dashboard/reports/costs/${period}`;
}

export function listMyCostStatements(token: string): Promise<MyCostStatementsDto> {
    return call<MyCostStatementsDto>("GET", "/v1/users/me/cost-statements", undefined, auth(token));
}

export function getCostStatement(token: string, period: string, userId?: string): Promise<CostStatementDto> {
    return call<CostStatementDto>("GET", statementPath(period, userId), undefined, auth(token));
}

export function listAdminCostStatements(token: string, period: string): Promise<AdminCostStatementsDto> {
    return call<AdminCostStatementsDto>("GET", `/v1/admin/cost-statements?period=${encodeURIComponent(period)}`, undefined, auth(token));
}

export async function downloadCostStatement(period: string, format: CostStatementFormat, userId?: string): Promise<void> {
    await downloadAuthenticatedFile(`${getApiBaseUrl()}${statementPath(period, userId)}/export.${format}`, { method: "GET" }, `andy-costi-${period}.${format}`);
}
