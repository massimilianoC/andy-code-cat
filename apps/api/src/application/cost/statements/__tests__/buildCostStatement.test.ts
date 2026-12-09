import { describe, expect, it } from "vitest";
import { canonicalJson } from "@andy-code-cat/contracts";
import { buildCostStatementContent, costStatementHash } from "../buildCostStatement";
import { closesAt, duePeriods, localDay, periodOf, periodRange, periodsBetween } from "../costStatementPeriod";
import { ACCOUNT, GUEST_PROJECT, KIOSK, OTHER, PROJECT_A, PROJECT_B, PROJECT_GONE, tx } from "./costStatementFixtures";

const names = {
    [PROJECT_A]: { name: "Sito pizzeria", deleted: false, kind: "project" as const },
    [PROJECT_GONE]: { name: "Vecchio sito", deleted: true, kind: "project" as const },
    [KIOSK]: { name: "Kiosk fiera", deleted: false, kind: "kiosk" as const },
};
const account = { email: "owner@example.com", name: "Owner Test" };

function december() {
    return [
        tx({ createdAt: new Date("2026-12-01T09:00:00.000Z"), totalEur: 0.0123, txId: "TX-A" }),
        tx({ createdAt: new Date("2026-12-01T09:00:00.000Z"), totalEur: 0.5, txId: "TX-B", projectId: PROJECT_B, resourceType: "image.gen", resourceSubtype: "black-forest-labs/FLUX.1-schnell", units: { imageCount: 1 } }),
        tx({ createdAt: new Date("2026-12-10T12:00:00.000Z"), totalEur: 0.25, txId: "TX-C", projectId: PROJECT_GONE, costBasis: "estimate" }),
        tx({ createdAt: new Date("2026-12-11T12:00:00.000Z"), totalEur: 0.1, txId: "TX-D", projectId: GUEST_PROJECT, kioskId: KIOSK, kioskGuest: true }),
        tx({ createdAt: new Date("2026-12-12T12:00:00.000Z"), totalEur: 9.99, txId: "TX-V", status: "voided", voidedByTxId: "TX-E" }),
        // The correction of the voided row: counted in the month it was written.
        tx({ createdAt: new Date("2026-12-12T12:05:00.000Z"), totalEur: 0.99, txId: "TX-E" }),
        tx({ createdAt: new Date("2026-12-13T12:00:00.000Z"), totalEur: 0.01, txId: "TX-F", resourceSubtype: undefined, kioskId: KIOSK }),
    ];
}

describe("Europe/Rome periods", () => {
    it("bounds winter and summer months at local midnight", () => {
        expect(periodRange("2026-12")).toEqual({ from: new Date("2026-11-30T23:00:00.000Z"), to: new Date("2026-12-31T23:00:00.000Z") });
        // March starts in winter time and ends in summer time.
        expect(periodRange("2027-03")).toEqual({ from: new Date("2027-02-28T23:00:00.000Z"), to: new Date("2027-03-31T22:00:00.000Z") });
        expect(periodRange("2027-07").from).toEqual(new Date("2027-06-30T22:00:00.000Z"));
        expect(closesAt("2026-12")).toEqual(new Date("2027-01-02T23:00:00.000Z"));
    });

    it("places an instant in its local month and day", () => {
        expect(periodOf(new Date("2026-11-30T23:30:00.000Z"))).toBe("2026-12");
        expect(periodOf(new Date("2026-12-31T22:59:59.999Z"))).toBe("2026-12");
        expect(periodOf(new Date("2026-12-31T23:00:00.000Z"))).toBe("2027-01");
        expect(localDay(new Date("2027-06-30T22:30:00.000Z"))).toBe("2027-07-01");
    });

    it("lists months and due months", () => {
        expect(periodsBetween("2026-11", "2027-02")).toEqual(["2027-02", "2027-01", "2026-12", "2026-11"]);
        expect(periodsBetween("2027-03", "2027-02")).toEqual([]);
        expect(duePeriods(new Date("2027-01-02T22:59:59.000Z"))).toEqual([]);
        expect(duePeriods(new Date("2027-01-02T23:00:00.000Z"))).toEqual(["2026-12"]);
        expect(duePeriods(new Date("2027-03-15T00:00:00.000Z"))).toEqual(["2026-12", "2027-01", "2027-02"]);
    });
});

describe("buildCostStatementContent", () => {
    it("is deterministic: the same rows in any order give byte-identical JSON and the same hash", () => {
        const rows = december();
        const first = costStatementHash(buildCostStatementContent({ accountId: ACCOUNT, account, period: "2026-12", rows, names }));
        const shuffled = [rows[5]!, rows[2]!, rows[0]!, rows[6]!, rows[1]!, rows[4]!, rows[3]!];
        const second = costStatementHash(buildCostStatementContent({ accountId: ACCOUNT, account, period: "2026-12", rows: shuffled, names: { ...names } }));
        expect(second.canonical).toBe(first.canonical);
        expect(second.contentHash).toBe(first.contentHash);
        expect(first.contentHash).toMatch(/^[0-9a-f]{64}$/);
        // Any change of a row changes the hash.
        const changed = rows.map((row) => (row.txId === "TX-A" ? { ...row, totalEur: 0.0124 } : row));
        expect(costStatementHash(buildCostStatementContent({ accountId: ACCOUNT, account, period: "2026-12", rows: changed, names })).contentHash).not.toBe(first.contentHash);
    });

    it("leaves voided rows out, counts corrections in their month, sums in exact micro-euros", () => {
        const content = buildCostStatementContent({ accountId: ACCOUNT, account, period: "2026-12", rows: december(), names });
        expect(content.totals.voidedRowsExcluded).toBe(1);
        expect(content.rows.map((row) => row.txId)).toEqual(["TX-A", "TX-B", "TX-C", "TX-D", "TX-E", "TX-F"]);
        expect(content.totals.totalMicroEur).toBe(12_300 + 500_000 + 250_000 + 100_000 + 990_000 + 10_000);
        expect(content.totals.chargeCents).toBe(186);
        expect(content.totals.estimatedMicroEur).toBe(250_000);
        expect(content.totals.imageCount).toBe(1);
    });

    it("keeps only the account's rows inside the Europe/Rome month", () => {
        const rows = [
            tx({ createdAt: new Date("2026-11-30T22:59:59.000Z"), txId: "TX-NOV" }), // 23:59:59 on 30 Nov in Rome
            tx({ createdAt: new Date("2026-11-30T23:00:00.000Z"), txId: "TX-DEC-FIRST" }), // 00:00 on 1 Dec
            tx({ createdAt: new Date("2026-12-31T22:59:59.000Z"), txId: "TX-DEC-LAST" }),
            tx({ createdAt: new Date("2026-12-31T23:00:00.000Z"), txId: "TX-JAN" }),
            tx({ createdAt: new Date("2026-12-15T10:00:00.000Z"), txId: "TX-OTHER", userId: OTHER }),
        ];
        const content = buildCostStatementContent({ accountId: ACCOUNT, account, period: "2026-12", rows, names });
        expect(content.rows.map((row) => [row.txId, row.day])).toEqual([["TX-DEC-FIRST", "2026-12-01"], ["TX-DEC-LAST", "2026-12-31"]]);
        expect(content.byDay).toHaveLength(31);
        expect(content.byDay[0]).toMatchObject({ day: "2026-12-01", txCount: 1 });
        expect(content.byDay[30]).toMatchObject({ day: "2026-12-31", txCount: 1 });
        expect(content.byDay[15]).toMatchObject({ day: "2026-12-16", txCount: 0, totalMicroEur: 0 });
    });

    it("names deleted projects and puts kiosk guests on their own lines", () => {
        const content = buildCostStatementContent({ accountId: ACCOUNT, account, period: "2026-12", rows: december(), names });
        expect(content.byProject.map((line) => [line.projectId, line.name, line.deleted, line.totalMicroEur])).toEqual([
            [PROJECT_A, "Sito pizzeria", false, 12_300 + 990_000 + 10_000],
            [PROJECT_B, null, true, 500_000],
            [PROJECT_GONE, "Vecchio sito", true, 250_000],
        ]);
        // The owner's own run inside the kiosk (TX-F) is the owner's use, not a guest line.
        expect(content.byKiosk).toEqual([{ kioskId: KIOSK, name: "Kiosk fiera", deleted: false, providerMicroEur: 80_000, infraMicroEur: 5_000, markupMicroEur: 15_000, totalMicroEur: 100_000, txCount: 1, totalTokens: 1500 }]);
        const lines = [...content.byProject, ...content.byKiosk];
        expect(lines.reduce((sum, line) => sum + line.totalMicroEur, 0)).toBe(content.totals.totalMicroEur);
        expect(content.byKind.map((line) => line.resourceType)).toEqual(["llm.chat", "image.gen"]);
        expect(content.byModel.find((line) => line.model === null)?.txCount).toBe(1);
        expect(content.rates).toEqual([{ usdToEurRate: 0.92, platformMarkupPct: 0.1, infraCostPct: 0.05, txCount: 6 }]);
    });

    it("states an empty month at 0 €", () => {
        const content = buildCostStatementContent({ accountId: ACCOUNT, account, period: "2027-02", rows: [], names: {} });
        expect(content.totals).toMatchObject({ totalMicroEur: 0, chargeCents: 0, txCount: 0 });
        expect(content.byDay).toHaveLength(28);
        expect(canonicalJson(content)).toContain('"period":"2027-02"');
    });
});
