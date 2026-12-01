import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * docs/architecture/DATA_MODEL.md is the map of the MongoDB collections: a repository that starts
 * using a collection the map does not list fails here, so the map cannot drift from the code.
 */
describe("data model map", () => {
    it("lists every collection a Mongo repository uses", () => {
        const repoDir = path.resolve(__dirname, "..");
        const doc = fs.readFileSync(path.resolve(__dirname, "../../../../../../docs/architecture/DATA_MODEL.md"), "utf8");
        const used = new Set<string>();
        for (const file of fs.readdirSync(repoDir).filter((name) => /^Mongo.*\.ts$/.test(name))) {
            const source = fs.readFileSync(path.join(repoDir, file), "utf8");
            for (const match of source.matchAll(/(?:COLLECTION(?:_NAME)?\s*=\s*|collection(?:<[^>]*>)?\()"([a-z_]+)"/g)) used.add(match[1]!);
        }
        expect(used.size).toBeGreaterThan(30);
        const missing = [...used].filter((name) => !doc.includes(`\`${name}\``));
        expect(missing).toEqual([]);
    });
});
