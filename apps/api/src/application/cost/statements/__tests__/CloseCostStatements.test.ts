import { describe, expect, it } from "vitest";
import AdmZip from "adm-zip";
import type { CostMonthlyStatement } from "../../../../domain/entities/CostMonthlyStatement";
import type { CostTransaction } from "../../../../domain/entities/CostTransaction";
import type { User } from "../../../../domain/entities/User";
import type { CostMonthlyStatementRepository } from "../../../../domain/repositories/CostMonthlyStatementRepository";
import type { NewEmailOutboxItem } from "../../../../domain/email/Email";
import { CostStatements } from "../CostStatements";
import { CloseCostStatements, buildCostStatementEmail } from "../CloseCostStatements";
import { encodeCostStatementCsv } from "../costStatementCsv";
import { COST_STATEMENT_SHEETS, encodeCostStatementXlsx } from "../costStatementXlsx";
import { ACCOUNT, GUEST_PROJECT, KIOSK, OTHER, PROJECT_A, tx } from "./costStatementFixtures";

function user(id: string, email: string, createdAt = new Date("2026-11-01T00:00:00.000Z")): User {
    return { id, email, passwordHash: "x", emailVerified: true, isBlocked: false, roles: ["user"], createdAt, firstName: "Ada", lastName: "Lovelace" };
}

class MemoryStatements implements CostMonthlyStatementRepository {
    readonly docs: CostMonthlyStatement[] = [];
    async insertClosed(statement: Omit<CostMonthlyStatement, "id">): Promise<"inserted" | "exists"> {
        if (this.docs.some((doc) => doc.accountId === statement.accountId && doc.period === statement.period && doc.version === statement.version)) return "exists";
        this.docs.push({ id: `s-${this.docs.length}`, ...statement });
        return "inserted";
    }
    private latest(docs: CostMonthlyStatement[]) {
        const byKey = new Map<string, CostMonthlyStatement>();
        for (const doc of docs) {
            const key = `${doc.accountId}|${doc.period}`;
            if ((byKey.get(key)?.version ?? 0) < doc.version) byKey.set(key, doc);
        }
        return [...byKey.values()];
    }
    async findLatest(accountId: string, period: string) {
        return this.latest(this.docs.filter((doc) => doc.accountId === accountId && doc.period === period))[0] ?? null;
    }
    async listLatestForAccount(accountId: string) {
        return this.latest(this.docs.filter((doc) => doc.accountId === accountId));
    }
    async listLatestForPeriod(period: string) {
        return this.latest(this.docs.filter((doc) => doc.period === period));
    }
}

function setup(options: { now: Date; emailOnClose?: boolean; rows?: CostTransaction[] }) {
    let now = options.now;
    const rows: CostTransaction[] = options.rows ?? [
        tx({ createdAt: new Date("2026-12-05T10:00:00.000Z"), totalEur: 1.2345678, txId: "TX-1" }),
        tx({ createdAt: new Date("2026-12-06T10:00:00.000Z"), totalEur: 0.5, txId: "TX-2", projectId: GUEST_PROJECT, kioskId: KIOSK, kioskGuest: true }),
        tx({ createdAt: new Date("2026-12-07T10:00:00.000Z"), totalEur: 2, txId: "TX-3", userId: OTHER }),
    ];
    const users = [user(ACCOUNT, "owner@example.com"), user(OTHER, "other@example.com")];
    const statements = new MemoryStatements();
    const ledger = {
        async listForStatement(range: { from: Date; to: Date; userId?: string }) {
            return rows.filter((row) => row.createdAt >= range.from && row.createdAt < range.to && (!range.userId || row.userId === range.userId));
        },
    };
    const queued: NewEmailOutboxItem[] = [];
    const useCase = new CostStatements({
        ledger,
        statements,
        users: {
            async findById(id: string) { return users.find((candidate) => candidate.id === id) ?? null; },
            async listPaginated() { return { users, total: users.length }; },
        },
        names: { async namesByIds() { return { [PROJECT_A]: { name: "Sito; \"pizzeria\"", deleted: false, kind: "project" as const }, [KIOSK]: { name: "Kiosk fiera", deleted: true, kind: "kiosk" as const } }; } },
        now: () => now,
    });
    const closer = new CloseCostStatements({
        statementsUseCase: useCase,
        ledger,
        statements,
        settings: async () => ({ emailOnClose: options.emailOnClose ?? false }),
        email: {
            appBaseUrl: "https://andy.example/",
            queue: {
                async enqueue(item: NewEmailOutboxItem) {
                    if (queued.some((existing) => existing.idempotencyKey === item.idempotencyKey)) return "duplicate" as const;
                    queued.push(item);
                    return "queued" as const;
                },
            },
        },
        now: () => now,
    });
    return { useCase, closer, statements, rows, queued, setNow: (next: Date) => { now = next; } };
}

describe("CloseCostStatements", () => {
    it("closes nothing before day 3 of the next month (Europe/Rome)", async () => {
        const { closer, statements } = setup({ now: new Date("2027-01-02T22:59:00.000Z") });
        expect(await closer.tick()).toEqual({ closed: 0, failed: 0, emailsQueued: 0 });
        expect(statements.docs).toHaveLength(0);
    });

    it("closes every account once, idempotently, and never rewrites a closed statement", async () => {
        const { useCase, closer, statements, rows, setNow } = setup({ now: new Date("2027-01-03T08:00:00.000Z") });
        const draft = await useCase.statement(ACCOUNT, "2026-12");
        expect(draft.status).toBe("draft");

        expect(await closer.tick()).toMatchObject({ closed: 2, failed: 0 });
        expect(await closer.tick()).toMatchObject({ closed: 0 });
        expect(statements.docs.map((doc) => [doc.accountId, doc.period, doc.version])).toEqual([[ACCOUNT, "2026-12", 1], [OTHER, "2026-12", 1]]);

        const closed = await useCase.statement(ACCOUNT, "2026-12");
        expect(closed).toMatchObject({ status: "closed", version: 1, closedAt: "2027-01-03T08:00:00.000Z" });
        // A draft and the statement closed from the same rows are the same document.
        expect(closed.contentHash).toBe(draft.contentHash);
        expect(closed.totals.totalMicroEur).toBe(1_234_568 + 500_000);

        // Late changes to the ledger do not touch the closed month.
        rows.push(tx({ createdAt: new Date("2026-12-20T10:00:00.000Z"), totalEur: 5, txId: "TX-LATE" }));
        rows[0]!.status = "voided";
        setNow(new Date("2027-02-10T08:00:00.000Z"));
        await closer.tick();
        const again = await useCase.statement(ACCOUNT, "2026-12");
        expect(again.contentHash).toBe(closed.contentHash);
        expect(again.totals.txCount).toBe(2);
        expect(statements.docs.filter((doc) => doc.period === "2026-12")).toHaveLength(2);
        expect(statements.docs.filter((doc) => doc.period === "2027-01")).toHaveLength(2);
    });

    it("refuses a stored statement that no longer matches its hash", async () => {
        const { useCase, closer, statements } = setup({ now: new Date("2027-01-03T08:00:00.000Z") });
        await closer.tick();
        statements.docs[0]!.canonicalJson = statements.docs[0]!.canonicalJson.replace("2026-12", "2026-11");
        await expect(useCase.statement(ACCOUNT, "2026-12")).rejects.toMatchObject({ code: "COST_STATEMENT_INTEGRITY" });
    });

    it("queues no e-mail by default, one per closed statement when the superadmin turns it on", async () => {
        const off = setup({ now: new Date("2027-01-03T08:00:00.000Z") });
        await off.closer.tick();
        expect(off.queued).toHaveLength(0);

        const on = setup({ now: new Date("2027-01-03T08:00:00.000Z"), emailOnClose: true });
        expect(await on.closer.tick()).toMatchObject({ closed: 2, emailsQueued: 2 });
        await on.closer.tick();
        expect(on.queued).toHaveLength(2);
        expect(on.queued[0]).toMatchObject({ type: "cost_statement_closed", idempotencyKey: `cost-statement:${ACCOUNT}:2026-12:v1`, ownerUserId: ACCOUNT });
        expect(on.queued[0]!.message.text).toContain("https://andy.example/dashboard/reports/costs/2026-12");
        expect(on.queued[0]!.message.text).toContain("1,73 €");
    });
});

describe("CostStatements", () => {
    it("lists the account's months from the first statement month, newest first", async () => {
        const { useCase } = setup({ now: new Date("2027-01-15T08:00:00.000Z") });
        const list = await useCase.listForAccount(ACCOUNT);
        expect(list.map((item) => [item.period, item.status])).toEqual([["2027-01", "draft"], ["2026-12", "draft"]]);
        await expect(useCase.statement(ACCOUNT, "2026-11")).rejects.toMatchObject({ code: "COST_STATEMENT_PERIOD_UNAVAILABLE" });
        await expect(useCase.statement(ACCOUNT, "2027-02")).rejects.toMatchObject({ code: "COST_STATEMENT_PERIOD_UNAVAILABLE" });
        await expect(useCase.statement(ACCOUNT, "2026-1")).rejects.toMatchObject({ code: "INVALID_PERIOD", statusCode: 400 });
    });

    it("gives the superadmin every account of the month with the same figures", async () => {
        const { useCase } = setup({ now: new Date("2026-12-20T08:00:00.000Z") });
        const list = await useCase.listForPeriod("2026-12");
        expect(list.accounts.map((account) => [account.accountId, account.totalMicroEur, account.status])).toEqual([[OTHER, 2_000_000, "draft"], [ACCOUNT, 1_734_568, "draft"]]);
        expect(list.periodState).toBe("open");
        const own = await useCase.statement(ACCOUNT, "2026-12");
        expect(list.accounts.find((account) => account.accountId === ACCOUNT)?.contentHash).toBe(own.contentHash);
    });
});

describe("statement exports", () => {
    it("writes the CSV with BOM, `;`, CRLF, decimal comma and quoted text", async () => {
        const { useCase } = setup({ now: new Date("2026-12-20T08:00:00.000Z") });
        const csv = encodeCostStatementCsv(await useCase.statement(ACCOUNT, "2026-12"));
        expect(csv.startsWith("﻿Data e ora (UTC);Giorno;Transazione;")).toBe(true);
        const lines = csv.split("\r\n");
        expect(lines).toHaveLength(5); // header, two rows, total, final empty string
        expect(lines[1]).toContain(';"Sito; ""pizzeria""";');
        expect(lines[1]).toContain(";1,234568");
        expect(lines[2]).toContain(";Kiosk fiera (eliminato);sì;");
        expect(lines[3]).toMatch(/^Totale;;2026-12;/);
        expect(lines[3]!.endsWith(";1,734568")).toBe(true);
        for (const line of lines.slice(0, 4)) expect(line.split(";").length).toBe(lines[0]!.split(";").length + (line === lines[1] ? 1 : 0));
    });

    it("writes an Excel workbook with the seven Italian sheets and euro formats", async () => {
        const { useCase } = setup({ now: new Date("2026-12-20T08:00:00.000Z") });
        const buffer = await encodeCostStatementXlsx(await useCase.statement(ACCOUNT, "2026-12"));
        const zip = new AdmZip(buffer);
        const workbook = zip.readAsText("xl/workbook.xml");
        const sheetNames = [...workbook.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((match) => match[1]);
        expect(sheetNames).toEqual([...COST_STATEMENT_SHEETS]);
        expect(zip.readAsText("xl/styles.xml")).toContain("&quot;€&quot;");
        const summary = zip.readAsText("xl/worksheets/sheet1.xml") + zip.readAsText("xl/sharedStrings.xml");
        expect(summary).toContain("owner@example.com");
        expect(summary).toContain("Totale da addebitare");
        const rowsSheet = zip.readAsText("xl/worksheets/sheet7.xml");
        expect(rowsSheet).toContain("<v>1.234568</v>");
    });
});

describe("buildCostStatementEmail", () => {
    it("carries the total and the link only", () => {
        const message = buildCostStatementEmail({ to: "a@b.it", period: "2026-12", totalMicroEur: 12_345_000, reportUrl: "https://x/dashboard/reports/costs/2026-12" });
        expect(message.subject).toBe("Andy — rendiconto costi di dicembre 2026");
        expect(message.text).toContain("Totale: 12,35 €");
    });
});
