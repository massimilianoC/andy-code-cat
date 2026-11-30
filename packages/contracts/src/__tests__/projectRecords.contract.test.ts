import { describe, expect, it } from "vitest";
import {
    RECORD_BLUEPRINTS,
    RECORD_BLUEPRINT_IDS,
    createRecordCollectionsSchema,
    isBreakingRecordSchemaChange,
    recordCollectionDefinitionSchema,
    validateRecordData,
    writeProjectRecordSchema,
    type RecordCollectionDefinition,
} from "../projectRecords";

const products = recordCollectionDefinitionSchema.parse(RECORD_BLUEPRINTS.catalogue.collections[1]);

describe("record collection definitions", () => {
    it("parses every blueprint, and a collection only points to collections listed before it", () => {
        for (const id of RECORD_BLUEPRINT_IDS) {
            const seen = new Set<string>();
            for (const input of RECORD_BLUEPRINTS[id].collections) {
                const definition = recordCollectionDefinitionSchema.parse(input);
                seen.add(definition.id);
                for (const field of definition.fields.filter((f) => f.type === "ref")) {
                    expect(seen.has(field.refCollection!)).toBe(true);
                }
            }
        }
    });

    it("refuses a title that is not a required text field, repeated keys, reserved keys and too many indexes", () => {
        const base = { id: "things", label: "Things", titleField: "name", fields: [{ key: "name", label: "Name", type: "text", required: true }] };
        expect(recordCollectionDefinitionSchema.safeParse(base).success).toBe(true);
        expect(recordCollectionDefinitionSchema.safeParse({ ...base, titleField: "missing" }).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse({ ...base, fields: [{ key: "name", label: "Name", type: "text" }] }).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse({ ...base, fields: [...base.fields, ...base.fields] }).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse({ ...base, fields: [...base.fields, { key: "status", label: "S", type: "text" }] }).success).toBe(false);
        const indexed = ["a", "b", "c", "d"].map((key) => ({ key, label: key, type: "number", indexed: true }));
        expect(recordCollectionDefinitionSchema.safeParse({ ...base, fields: [...base.fields, ...indexed] }).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse({ ...base, kind: "table", access: "public_read" }).success).toBe(false);
    });

    it("refuses field keys that could become MongoDB operators or paths, and options on the wrong type", () => {
        const field = (extra: object) => ({ id: "things", label: "Things", titleField: "name", fields: [{ key: "name", label: "Name", type: "text", required: true }, extra] });
        for (const key of ["$where", "a.b", "Name", "1x", "a-b"]) {
            expect(recordCollectionDefinitionSchema.safeParse(field({ key, label: "x", type: "text" })).success).toBe(false);
        }
        expect(recordCollectionDefinitionSchema.safeParse(field({ key: "kind", label: "x", type: "enum" })).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse(field({ key: "kind", label: "x", type: "text", options: ["a"] })).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse(field({ key: "owner", label: "x", type: "ref" })).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse(field({ key: "code", label: "x", type: "text", unique: true })).success).toBe(false);
        expect(recordCollectionDefinitionSchema.safeParse(field({ key: "code", label: "x", type: "text", unique: true, indexed: true })).success).toBe(true);
    });

    it("accepts either a blueprint or one collection, never both or neither", () => {
        expect(createRecordCollectionsSchema.safeParse({ blueprint: "news" }).success).toBe(true);
        expect(createRecordCollectionsSchema.safeParse({ blueprint: "shop" }).success).toBe(false);
        expect(createRecordCollectionsSchema.safeParse({}).success).toBe(false);
        expect(createRecordCollectionsSchema.safeParse({ blueprint: "news", collection: products }).success).toBe(false);
    });

    it("refuses unknown properties on a record write", () => {
        expect(writeProjectRecordSchema.safeParse({ data: {}, ownerUserId: "x" }).success).toBe(false);
    });
});

describe("validateRecordData", () => {
    it("normalizes valid values and drops empty optional ones", () => {
        const result = validateRecordData(products, {
            name: "  Torta  ", slug: "torta", price: "12.5", available: true, description: "", category: "c-1", image: null,
        });
        expect(result).toEqual({ ok: true, data: { name: "Torta", slug: "torta", price: 12.5, available: true, category: "c-1" } });
    });

    it("reports every invalid field with a stable code", () => {
        const result = validateRecordData(products, { slug: "x".repeat(121), price: -1, available: "yes", category: "../other", extra: 1 });
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.issues).toEqual(expect.arrayContaining([
            { field: "extra", code: "unknown_field" },
            { field: "name", code: "required" },
            { field: "slug", code: "too_long" },
            { field: "price", code: "out_of_range" },
            { field: "available", code: "wrong_type" },
            { field: "category", code: "invalid_format" },
        ]));
    });

    it("checks dates, e-mails, URLs and options", () => {
        const definition: Pick<RecordCollectionDefinition, "fields"> = recordCollectionDefinitionSchema.parse({
            id: "t", label: "T", titleField: "name", fields: [
                { key: "name", label: "N", type: "text", required: true },
                { key: "day", label: "D", type: "date" },
                { key: "mail", label: "M", type: "email" },
                { key: "site", label: "S", type: "url" },
                { key: "size", label: "Z", type: "enum", options: ["S", "M"] },
            ],
        });
        expect(validateRecordData(definition, { name: "a", day: "2026-12-01", mail: "Ada@Example.org", site: "https://example.org/a", size: "M" }))
            .toEqual({ ok: true, data: { name: "a", day: "2026-12-01", mail: "ada@example.org", site: "https://example.org/a", size: "M" } });
        const bad = validateRecordData(definition, { name: "a\nb", day: "2026-02-30", mail: "nope", site: "javascript:alert(1)", size: "XL" });
        expect(!("issues" in bad) ? [] : bad.issues.map((issue) => issue.code)).toEqual(["invalid_format", "invalid_format", "invalid_format", "invalid_format", "not_an_option"]);
    });
});

describe("isBreakingRecordSchemaChange", () => {
    it("is breaking only when stored values would be read differently", () => {
        const added = { fields: [...products.fields, { key: "notes", label: "Note", type: "longtext" as const, required: false, indexed: false, unique: false, public: false }] };
        expect(isBreakingRecordSchemaChange(products, added)).toBe(false);
        expect(isBreakingRecordSchemaChange(products, { fields: products.fields.filter((field) => field.key !== "price") })).toBe(true);
        expect(isBreakingRecordSchemaChange(products, { fields: products.fields.map((field) => field.key === "price" ? { ...field, type: "text" as const, min: undefined } : field) })).toBe(true);
        expect(isBreakingRecordSchemaChange(products, { fields: products.fields.map((field) => ({ ...field, label: `${field.label}!` })) })).toBe(false);
    });
});
