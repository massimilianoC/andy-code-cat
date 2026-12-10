import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * The spend gate reads the ledger and the credit movements before every paid call of a prepaid
 * account: their repositories create indexes once at boot (`ensureIndexes`, run by
 * ensureDatabaseIndexes), never in the collection accessor every read goes through.
 */
const REPOSITORIES = [
    "MongoCostTransactionRepository.ts",
    "MongoCreditMovementRepository.ts",
    "MongoRateCardRepository.ts",
];

/** The source without the body of `async ensureIndexes()`, braces matched. */
function withoutEnsureIndexes(source: string): string {
    const start = source.indexOf("async ensureIndexes(");
    if (start < 0) return source;
    let index = source.indexOf("{", start);
    let depth = 0;
    for (; index < source.length; index += 1) {
        if (source[index] === "{") depth += 1;
        else if (source[index] === "}" && --depth === 0) break;
    }
    return source.slice(0, start) + source.slice(index + 1);
}

describe("money indexes are created at boot, not on reads", () => {
    for (const file of REPOSITORIES) {
        it(`${file}: createIndex only inside ensureIndexes`, () => {
            const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
            expect(source).toContain("async ensureIndexes(");
            expect(withoutEnsureIndexes(source)).not.toContain("createIndex");
        });
    }

    it("ensureDatabaseIndexes runs them", () => {
        const boot = fs.readFileSync(path.resolve(__dirname, "../../db/ensureDatabaseIndexes.ts"), "utf8");
        for (const name of ["MongoCostTransactionRepository", "MongoCreditMovementRepository", "MongoRateCardRepository"]) {
            expect(boot).toContain(`new ${name}().ensureIndexes()`);
        }
    });
});
