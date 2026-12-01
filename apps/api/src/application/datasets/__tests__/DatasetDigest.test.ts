import { describe, expect, it } from "vitest";
import { buildDatasetStructuredData, normalizeDatasetBuffer } from "../DatasetRuntime";
import { describeDatasetColumn } from "../datasetDigest";

async function table(csv: string) {
    const dataset = await normalizeDatasetBuffer(Buffer.from(csv, "utf8"), "text/csv");
    return buildDatasetStructuredData(dataset!).tables[0]!;
}

describe("tabular knowledge digest", () => {
    it("finds categories, identifiers, medians and frequent values", async () => {
        const rows = ["codice,prodotto,categoria,prezzo"];
        for (let i = 1; i <= 12; i += 1) rows.push(`P${i},Prodotto ${i},${i % 3 === 0 ? "Forno" : "Dolci"},${i}`);
        const t = await table(rows.join("\n"));
        const column = (key: string) => t.columns.find((c) => c.key === key)!;
        expect(column("codice").uniqueCandidate).toBe(true);
        expect(column("categoria").enumCandidate).toBe(true);
        expect(column("categoria").topValues).toEqual([{ value: "Dolci", count: 8 }, { value: "Forno", count: 4 }]);
        expect(column("prezzo").median).toBe(6.5);
        expect(describeDatasetColumn(column("categoria"))).toBe("categoria: category, 2 values (Dolci ×8, Forno ×4)");
        expect(describeDatasetColumn(column("prezzo"))).toBe("prezzo: number 1–12, median 6.5");
        expect(describeDatasetColumn(column("codice"))).toBe("codice: identifier (every row different)");
    });

    it("does not take numeric ids for dates, and reads real dates", async () => {
        const t = await table("ordine,data\n10023,2026-12-01\n10024,2026-12-15\n10025,2027-01-03");
        expect(t.columns.find((c) => c.key === "ordine")!.valueType).toBe("number");
        const data = t.columns.find((c) => c.key === "data")!;
        expect(data.valueType).toBe("date");
        expect(describeDatasetColumn(data)).toBe("data: date 2026-12-01 → 2027-01-03");
    });

    it("samples rows across the whole table, first and last included", async () => {
        const rows = ["n,valore"];
        for (let i = 1; i <= 100; i += 1) rows.push(`${i},v${i}`);
        const t = await table(rows.join("\n"));
        expect(t.sampleRows).toHaveLength(10);
        expect(t.sampleRows[0]![0]).toBe("1");
        expect(t.sampleRows[9]![0]).toBe("100");
    });

    it("profiles a 150,000-value numeric column without overflowing the stack", async () => {
        const rows = ["valore"];
        for (let i = 0; i < 150_000; i += 1) rows.push(String(i));
        const t = await table(rows.join("\n"));
        expect(t.rowCount).toBe(150_000);
        expect(t.columns[0]!.max).toBeGreaterThan(100_000);
        expect(t.notes?.join(" ")).toContain("50000 rows spread over 150000");
    });
});
