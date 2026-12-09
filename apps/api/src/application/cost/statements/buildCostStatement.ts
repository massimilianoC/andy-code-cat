/**
 * The monthly cost statement as a pure function of the ledger rows (MONTHLY_BILLING_SPEC.md B1).
 *
 * Same rows, account and names in → byte-identical canonical JSON and hash out, whatever the order
 * the rows arrive in. Rules:
 * - only the account's rows written inside the month (Europe/Rome) count; voided rows are left out
 *   (and counted in `voidedRowsExcluded`); correction rows count in the month they were written;
 * - amounts follow the rounding stated in packages/contracts costStatement.ts (integer µ€);
 * - a row is a kiosk guest line when it carries `kioskGuest` and a `kioskId`; every other row is the
 *   account's own use of its project. `byProject` + `byKiosk` partition the total; `byKind`,
 *   `byModel` and `byDay` each cover every row;
 * - sort orders: rows by createdAt then txId; lines by total descending then key ascending (plain
 *   code-unit comparison, never locale-dependent); days in calendar order; rates by value.
 */
import { createHash } from "crypto";
import {
    COST_STATEMENT_SCHEMA_VERSION,
    COST_STATEMENT_TIME_ZONE,
    canonicalJson,
    eurToMicro,
    microToCents,
    type CostStatementAmounts,
    type CostStatementContent,
    type CostStatementRateLine,
    type CostStatementRow,
} from "@andy-code-cat/contracts";
import type { CostTransaction } from "../../../domain/entities/CostTransaction";
import type { ProjectNameEntry } from "../../../domain/repositories/ProjectNameDirectory";
import { closesAt, daysOfPeriod, localDay, periodRange } from "./costStatementPeriod";

export interface CostStatementInput {
    accountId: string;
    account: { email: string | null; name: string | null };
    period: string;
    /** The account's rows of the month, any status, any order. */
    rows: readonly CostTransaction[];
    /** Names of the projects and kiosks the rows point to (deleted ones included). */
    names: Readonly<Record<string, ProjectNameEntry>>;
}

function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function emptyAmounts(): CostStatementAmounts {
    return { providerMicroEur: 0, infraMicroEur: 0, markupMicroEur: 0, totalMicroEur: 0, txCount: 0, totalTokens: 0 };
}

function add(target: CostStatementAmounts, row: CostStatementRow): void {
    target.providerMicroEur += row.providerMicroEur;
    target.infraMicroEur += row.infraMicroEur;
    target.markupMicroEur += row.markupMicroEur;
    target.totalMicroEur += row.totalMicroEur;
    target.txCount += 1;
    target.totalTokens += row.totalTokens;
}

function count(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
}

function toRow(tx: CostTransaction): CostStatementRow {
    const kioskGuest = tx.kioskGuest === true && typeof tx.kioskId === "string" && tx.kioskId.length > 0;
    return {
        txId: tx.txId,
        createdAt: tx.createdAt.toISOString(),
        day: localDay(tx.createdAt),
        projectId: tx.projectId,
        kioskId: tx.kioskId ?? null,
        kioskGuest,
        resourceType: tx.resourceType,
        model: tx.resourceSubtype ? tx.resourceSubtype : null,
        costBasis: tx.costBasis ?? null,
        promptTokens: count(tx.units?.promptTokens),
        completionTokens: count(tx.units?.completionTokens),
        totalTokens: count(tx.units?.totalTokens),
        imageCount: count(tx.units?.imageCount),
        providerMicroEur: eurToMicro(tx.providerCostEur),
        infraMicroEur: eurToMicro(tx.infraCostEur),
        markupMicroEur: eurToMicro(tx.platformMarkupEur),
        totalMicroEur: eurToMicro(tx.totalEur),
    };
}

/** Groups rows under a key, then orders the groups by total descending, key ascending. */
function groupLines<K extends string, L extends CostStatementAmounts>(
    rows: readonly CostStatementRow[],
    keyOf: (row: CostStatementRow) => string,
    line: (key: string, amounts: CostStatementAmounts) => L,
): L[] {
    const groups = new Map<string, CostStatementAmounts>();
    for (const row of rows) {
        const key = keyOf(row);
        const amounts = groups.get(key) ?? emptyAmounts();
        add(amounts, row);
        groups.set(key, amounts);
    }
    return [...groups.entries()]
        .sort(([keyA, a], [keyB, b]) => b.totalMicroEur - a.totalMicroEur || compareText(keyA, keyB))
        .map(([key, amounts]) => line(key as K, amounts));
}

/** The rate snapshots the rows were priced with (the figures, not the instant they were read). */
function rateLines(rows: readonly CostTransaction[]): CostStatementRateLine[] {
    const groups = new Map<string, CostStatementRateLine>();
    for (const tx of rows) {
        const snapshot = tx.ratesSnapshot;
        if (!snapshot || typeof snapshot.usdToEurRate !== "number") continue;
        const line = {
            usdToEurRate: snapshot.usdToEurRate,
            platformMarkupPct: typeof snapshot.platformMarkupPct === "number" ? snapshot.platformMarkupPct : 0,
            infraCostPct: typeof snapshot.infraCostPct === "number" ? snapshot.infraCostPct : 0,
        };
        const key = `${line.usdToEurRate}|${line.platformMarkupPct}|${line.infraCostPct}`;
        const existing = groups.get(key);
        if (existing) existing.txCount += 1;
        else groups.set(key, { ...line, txCount: 1 });
    }
    return [...groups.values()].sort((a, b) =>
        a.usdToEurRate - b.usdToEurRate || a.platformMarkupPct - b.platformMarkupPct || a.infraCostPct - b.infraCostPct);
}

export function buildCostStatementContent(input: CostStatementInput): CostStatementContent {
    const { from, to } = periodRange(input.period);
    const inScope = input.rows.filter((tx) =>
        tx.userId === input.accountId && tx.createdAt.getTime() >= from.getTime() && tx.createdAt.getTime() < to.getTime());
    const settled = inScope
        .filter((tx) => tx.status === "settled")
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || compareText(a.txId, b.txId));
    const rows = settled.map(toRow);

    const all = emptyAmounts();
    let estimatedMicroEur = 0;
    let imageCount = 0;
    for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]!;
        add(all, row);
        imageCount += row.imageCount;
        if (row.costBasis === "estimate") estimatedMicroEur += row.totalMicroEur;
    }

    const nameOf = (id: string) => input.names[id];
    const own = rows.filter((row) => !row.kioskGuest);
    const guests = rows.filter((row) => row.kioskGuest);

    const days = new Map(daysOfPeriod(input.period).map((day) => [day, emptyAmounts()]));
    for (const row of rows) {
        const amounts = days.get(row.day);
        if (amounts) add(amounts, row);
    }

    return {
        schemaVersion: COST_STATEMENT_SCHEMA_VERSION,
        accountId: input.accountId,
        account: { email: input.account.email, name: input.account.name },
        period: input.period,
        timeZone: COST_STATEMENT_TIME_ZONE,
        from: from.toISOString(),
        to: to.toISOString(),
        closesAt: closesAt(input.period).toISOString(),
        currency: "EUR",
        totals: {
            ...all,
            chargeCents: microToCents(all.totalMicroEur),
            estimatedMicroEur,
            imageCount,
            voidedRowsExcluded: inScope.length - settled.length,
        },
        byProject: groupLines(own, (row) => row.projectId, (projectId, amounts) => {
            const entry = nameOf(projectId);
            return { projectId, name: entry?.name || null, deleted: entry ? entry.deleted : true, ...amounts };
        }),
        byKiosk: groupLines(guests, (row) => row.kioskId ?? "", (kioskId, amounts) => {
            const entry = nameOf(kioskId);
            return { kioskId, name: entry?.name || null, deleted: entry ? entry.deleted : true, ...amounts };
        }),
        byKind: groupLines(rows, (row) => row.resourceType, (resourceType, amounts) => ({ resourceType, ...amounts })),
        // "\u0000" sorts before every model id: rows without a model are grouped apart, not mixed with one.
        byModel: groupLines(rows, (row) => row.model ?? "\u0000", (model, amounts) => ({ model: model === "\u0000" ? null : model, ...amounts })),
        byDay: [...days.entries()].map(([day, amounts]) => ({ day, ...amounts })),
        rates: rateLines(settled),
        rows,
    };
}

/** Ids the statement needs names for: the projects of the rows and the kiosks of the guest rows. */
export function namedIdsOf(rows: readonly CostTransaction[]): string[] {
    const ids = new Set<string>();
    for (const tx of rows) {
        ids.add(tx.projectId);
        if (tx.kioskId) ids.add(tx.kioskId);
    }
    return [...ids].sort();
}

/** sha256 (hex) of the content's canonical JSON. */
export function costStatementHash(content: CostStatementContent): { canonical: string; contentHash: string } {
    const canonical = canonicalJson(content);
    return { canonical, contentHash: createHash("sha256").update(canonical, "utf8").digest("hex") };
}
