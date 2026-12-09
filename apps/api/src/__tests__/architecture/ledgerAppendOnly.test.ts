/**
 * The cost ledger is append-only (C0, COST_TRANSACTION_LEDGER_SPEC.md §0): one immutable row per
 * event, inserted by `MongoCostTransactionRepository` and never updated or deleted. The one write to
 * existing rows is account deletion (`anonymizeUser`, rule 12), marked in its body.
 *
 * Static, over the source with comments stripped:
 * - outside the repository nothing names the `cost_transactions` collection, except the operator
 *   scripts listed below with their reason;
 * - inside the repository no update, replace, delete, find-and-modify or bulk write exists, except
 *   in the body of `anonymizeUser`, which carries the marker.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");
const REPOSITORY = "infra/repositories/MongoCostTransactionRepository.ts";
const EXCEPTION_MARKER = "// append-only exception: rule 12";

/** Operator scripts that touch the collection directly, each run by hand and never by the app. */
const ALLOWED_OUTSIDE_REPOSITORY: Record<string, string> = {
    "scripts/backfill-cost-transactions.ts": "one-time import of pre-ledger costs (inserts only)",
    "scripts/backfill-cost-ledger-fields.ts": "one-time fill of costBasis/actorUserId on rows written before 2026-12-08",
    "scripts/migrate-kiosks-to-projects.ts": "one-time rewrite of legacy kiosk ids (KIOSK_MODE.md K1)",
    "scripts/session-export.js": "read-only export of one work session for debugging",
};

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

describe("cost ledger append-only", () => {
    it("is named only by its repository and the operator scripts allowed to", () => {
        const offenders = sourceFiles(SRC)
            .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
            .filter((rel) => rel !== REPOSITORY && !(rel in ALLOWED_OUTSIDE_REPOSITORY))
            .filter((rel) => stripComments(fs.readFileSync(path.join(SRC, rel), "utf8")).includes("cost_transactions"));
        expect(offenders).toEqual([]);
        // An allowed script that no longer exists leaves the list.
        for (const rel of Object.keys(ALLOWED_OUTSIDE_REPOSITORY)) expect(fs.existsSync(path.join(SRC, rel)), rel).toBe(true);
    });

    it("never updates, replaces or deletes a row, except in anonymizeUser", () => {
        const raw = fs.readFileSync(path.join(SRC, REPOSITORY), "utf8");
        const body = methodBody(raw, "anonymizeUser");
        expect(body, "anonymizeUser must exist").not.toBeNull();
        const [start, end] = body!;
        expect(raw.slice(start, end)).toContain(EXCEPTION_MARKER);

        const rest = stripComments(raw.slice(0, start) + raw.slice(end));
        expect([...rest.matchAll(MUTATIONS)].map((match) => match[0])).toEqual([]);
        expect(rest).not.toMatch(/\bvoidTransaction\b/);
    });

    it("strips comments but keeps strings", () => {
        expect(stripComments(`const a = "mongodb://x"; // cost_transactions\n/* cost_transactions */ b('//')`))
            .toBe(`const a = "mongodb://x"; \n b('//')`);
    });
});
