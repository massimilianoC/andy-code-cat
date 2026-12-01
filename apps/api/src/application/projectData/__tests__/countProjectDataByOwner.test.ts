import { describe, expect, it } from "vitest";
import { countProjectDataByOwner } from "../countProjectDataByOwner";

describe("countProjectDataByOwner", () => {
    it("sums every store per project and asks each store for the same owner", async () => {
        const asked: string[] = [];
        const store = (map: Record<string, number>) => ({
            countByProjectForOwner: async (owner: string) => { asked.push(owner); return map; },
        });
        const totals = await countProjectDataByOwner([store({ a: 2, b: 1 }), store({ a: 3 }), store({})], "owner-1");
        expect(totals).toEqual({ a: 5, b: 1 });
        expect(asked).toEqual(["owner-1", "owner-1", "owner-1"]);
    });

    it("is empty without stores", async () => {
        expect(await countProjectDataByOwner([], "owner-1")).toEqual({});
    });
});
