import { describe, it, expect } from "vitest";
import { PROJECT_RECORDS_LIMITS, RECORD_BLUEPRINTS, recordCollectionDefinitionSchema, validateRecordData } from "@andy-code-cat/contracts";
import { collectionIdFromLabel, dataOfFormValues, fieldKeyFromLabel, formValuesOf, nearLimits, recordTitle } from "../recordsView";

const products = recordCollectionDefinitionSchema.parse(RECORD_BLUEPRINTS.catalogue.collections[1]);

describe("records editor view helpers", () => {
    it("round-trips a record through the form, and what the form sends validates", () => {
        const record = { id: "r-1", data: { name: "Sacher", slug: "sacher", price: 24, available: true, category: "c-1" } };
        const values = formValuesOf(products, record);
        expect(values).toMatchObject({ name: "Sacher", price: "24", available: true, description: "", image: "" });
        const data = dataOfFormValues(products, values);
        expect(data).toMatchObject({ price: 24, available: true, description: "" });
        expect(validateRecordData(products, data)).toEqual({ ok: true, data: record.data });
    });

    it("names a record by its title field, or by a short id when it is empty", () => {
        expect(recordTitle(products, { id: "abcdef123456", data: { name: "Sacher" } })).toBe("Sacher");
        expect(recordTitle(products, { id: "abcdef123456", data: {} })).toBe("abcdef12");
    });

    it("warns at 80 % of a limit", () => {
        const limits = PROJECT_RECORDS_LIMITS;
        expect(nearLimits({ limits, usage: { collections: 1, records: 10, bytes: 0 } })).toEqual([]);
        expect(nearLimits({ limits, usage: { collections: 16, records: 8_000, bytes: limits.bytesPerProject } })).toEqual(["collections", "records", "bytes"]);
    });

    it("derives keys and ids that the contract accepts, never reserved or taken", () => {
        expect(fieldKeyFromLabel("Prezzo di listino", [])).toBe("prezzoDiListino");
        expect(fieldKeyFromLabel("Città", [])).toBe("citta");
        expect(fieldKeyFromLabel("Status", [])).toBe("status2");
        expect(fieldKeyFromLabel("2 posti", [])).toBe("field2Posti");
        expect(fieldKeyFromLabel("Nome", ["nome"])).toBe("nome2");
        expect(collectionIdFromLabel("Menù del giorno", [])).toBe("menu-del-giorno");
        expect(collectionIdFromLabel("Eventi", ["eventi"])).toBe("eventi-2");
        expect(collectionIdFromLabel("2026", [])).toBe("c-2026");
    });
});
