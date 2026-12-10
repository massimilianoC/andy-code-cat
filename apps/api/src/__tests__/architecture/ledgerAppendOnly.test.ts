/**
 * The money collections are append-only (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rule 4):
 * - the cost ledger (C0, COST_TRANSACTION_LEDGER_SPEC.md §0): one immutable row per event, inserted
 *   by `MongoCostTransactionRepository`; the one write to existing rows is account deletion
 *   (`anonymizeUser`, rule 12), marked in its body;
 * - the credit movements (C1, §9.5), inserted by `MongoCreditMovementRepository`; the one write to
 *   existing movements is account deletion (`anonymizeAccount`, rule 12), marked in its body;
 * - the rate-card versions (C1, §9.2), inserted by `MongoRateCardRepository`; never changed.
 *
 * Static, over the source with comments stripped:
 * - outside its repository nothing names the collection, except the operator scripts listed below
 *   with their reason;
 * - inside the repository no update, replace, delete, find-and-modify or bulk write exists, except
 *   in the body of the marked anonymization.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");
const EXCEPTION_MARKER = "// append-only exception: rule 12";

interface AppendOnlyCollection {
    collection: string;
    repository: string;
    /** The one method allowed to write existing documents (account deletion), if any. */
    exception?: string;
    /** Operator scripts that touch the collection directly, each run by hand and never by the app. */
    allowedOutside: Record<string, string>;
}

const APPEND_ONLY: AppendOnlyCollection[] = [
    {
        collection: "cost_transactions",
        repository: "infra/repositories/MongoCostTransactionRepository.ts",
        exception: "anonymizeUser",
        allowedOutside: {
            "scripts/backfill-cost-transactions.ts": "one-time import of pre-ledger costs (inserts only)",
            "scripts/backfill-cost-ledger-fields.ts": "one-time fill of costBasis/actorUserId on rows written before 2026-12-08",
            "scripts/migrate-kiosks-to-projects.ts": "one-time rewrite of legacy kiosk ids (KIOSK_MODE.md K1)",
            "scripts/session-export.js": "read-only export of one work session for debugging",
        },
    },
    {
        collection: "credit_movements",
        repository: "infra/repositories/MongoCreditMovementRepository.ts",
        exception: "anonymizeAccount",
        allowedOutside: {},
    },
    {
        collection: "rate_card_versions",
        repository: "infra/repositories/MongoRateCardRepository.ts",
        allowedOutside: {},
    },
];

const MUTATIONS = /\.\s*(update\w*|replace\w*|delete\w*|findOneAnd\w*|bulkWrite|drop\w*|rename)\s*\(/g;

/** The source without comments; strings and template literals are kept as they are. */
function stripComments(source: string): string {
    let out = "";
    let i = 0;
    while (i < source.length) {
        const c = source[i]!;
        const next = source[i + 1];
        if (c === "/" && next === "/") {
            while (i < source.length && source[i] !== "\n") i += 1;
        } else if (c === "/" && next === "*") {
            const end = source.indexOf("*/", i + 2);
            i = end === -1 ? source.length : end + 2;
        } else if (c === "\"" || c === "'" || c === "`") {
            const start = i;
            i += 1;
            while (i < source.length && source[i] !== c) i += source[i] === "\\" ? 2 : 1;
            i += 1;
            out += source.slice(start, i);
        } else {
            out += c;
            i += 1;
        }
    }
    return out;
}

function sourceFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === "__tests__" || entry.name === "node_modules") continue;
            files.push(...sourceFiles(full));
        } else if (/\.(ts|js|mjs|cjs)$/.test(entry.name) && !/\.test\.(ts|js)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
            files.push(full);
        }
    }
    return files;
}

/** `[start, end)` of the body of `async <name>(…) { … }` in `source`. */
function methodBody(source: string, name: string): [number, number] | null {
    const head = source.search(new RegExp(`async\\s+${name}\\s*\\(`));
    if (head === -1) return null;
    const open = source.indexOf("{", source.indexOf(")", head));
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === "{") depth += 1;
        if (source[i] === "}" && --depth === 0) return [open, i + 1];
    }
    return null;
}

describe.each(APPEND_ONLY)("$collection is append-only", ({ collection, repository, exception, allowedOutside }) => {
    it("is named only by its repository and the operator scripts allowed to", () => {
        const offenders = sourceFiles(SRC)
            .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
            .filter((rel) => rel !== repository && !(rel in allowedOutside))
            .filter((rel) => stripComments(fs.readFileSync(path.join(SRC, rel), "utf8")).includes(collection));
        expect(offenders).toEqual([]);
        // An allowed script that no longer exists leaves the list.
        for (const rel of Object.keys(allowedOutside)) expect(fs.existsSync(path.join(SRC, rel)), rel).toBe(true);
    });

    it("never updates, replaces or deletes a document, except in its marked anonymization", () => {
        const raw = fs.readFileSync(path.join(SRC, repository), "utf8");
        let rest = raw;
        if (exception) {
            const body = methodBody(raw, exception);
            expect(body, `${exception} must exist`).not.toBeNull();
            const [start, end] = body!;
            expect(raw.slice(start, end)).toContain(EXCEPTION_MARKER);
            rest = raw.slice(0, start) + raw.slice(end);
        } else {
            expect(raw).not.toContain(EXCEPTION_MARKER);
        }
        const stripped = stripComments(rest);
        expect([...stripped.matchAll(MUTATIONS)].map((match) => match[0])).toEqual([]);
        expect(stripped).not.toMatch(/\bvoidTransaction\b/);
    });
});

describe("append-only test helpers", () => {
    it("strips comments but keeps strings", () => {
        expect(stripComments(`const a = "mongodb://x"; // cost_transactions\n/* cost_transactions */ b('//')`))
            .toBe(`const a = "mongodb://x"; \n b('//')`);
    });
});

/**
 * The prepaid cache (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §10.1–10.2) is **mutable by design**:
 * `credit_accounts` (cached balance and reserve) and `credit_actions` (open holds) are counters, not
 * records, so they are not append-only. They keep one writer, and the ledger stays the truth: the
 * reconciler corrects the cache and never writes a credit movement to fix a drift.
 */
describe.each(["credit_accounts", "credit_actions"])("%s is a cache with one writer", (collection) => {
    it("is named only by its store", () => {
        const offenders = sourceFiles(SRC)
            .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
            .filter((rel) => rel !== "infra/billing/MongoCreditHoldStore.ts")
            .filter((rel) => stripComments(fs.readFileSync(path.join(SRC, rel), "utf8")).includes(`"${collection}"`));
        expect(offenders).toEqual([]);
    });
});

describe("the credit cache reconciler", () => {
    it("never writes a movement: it reads the ledger and corrects the cache", () => {
        const source = stripComments(fs.readFileSync(path.join(SRC, "application/billing/CreditCacheReconciler.ts"), "utf8"));
        expect(source).not.toMatch(/\b(grant|append|adjustment|cancelGrant|restoreGrant)\b/);
        expect(source).not.toMatch(/Wallet|CreditMovementRepository/);
    });
});
