import { describe, expect, it } from "vitest";
import { applyAndyRuntime, readAndyRuntimeConfig, resolveAndyRuntimePlan } from "../andyRuntime";
import { ANDY_ERROR_CODES } from "../andyRuntimeErrors";
import { collectionsOf, formsManifestOf, parseServiceManifest, SERVICE_MANIFEST_JSON_SCHEMA } from "../serviceManifest";
import {
    ANDY_DATA_PROMPT_BLOCK,
    ANDY_DATA_QUERY_SOURCE,
    ANDY_DATA_SOURCE,
    collectionDefinitionFromDeclaration,
    normalizeSiteDataQuery,
    parseSiteDataQueryString,
    type SiteDataDataset,
    type SiteDataQuery,
} from "../siteData";
import { recordCollectionDefinitionSchema } from "../projectRecords";
import { runtimePlanSchema } from "../runtimePlan";

const CATEGORIES = {
    id: "categories",
    label: "Categorie",
    fields: [
        { id: "name", type: "text", label: "Nome", required: true, indexed: false, options: null, collection: null },
        { id: "position", type: "number", label: "Ordine", required: false, indexed: true, options: null, collection: null },
    ],
    seed: [
        { key: "escursioni", values: [{ field: "name", value: "Escursioni" }, { field: "position", value: 1 }] },
        { key: "corsi", values: [{ field: "name", value: "Corsi" }, { field: "position", value: 2 }] },
    ],
};
const EVENTS = {
    id: "events",
    label: "Eventi",
    fields: [
        { id: "title", type: "text", label: "Titolo", required: true, indexed: false, options: null, collection: null },
        { id: "date", type: "date", label: "Data", required: true, indexed: true, options: null, collection: null },
        { id: "category", type: "ref", label: "Categoria", required: false, indexed: true, options: null, collection: "categories" },
        { id: "sold_out", type: "boolean", label: "Esaurito", required: false, indexed: false, options: null, collection: null },
    ],
    // The model may write seed records as plain objects: read as pairs.
    seed: [
        { key: "monte-cucco", title: "Monte Cucco", date: "2026-12-10", category: "escursioni", sold_out: null },
        { key: "nodi", title: "Corso di nodi", date: "2026-12-03", category: "corsi" },
    ],
};

describe("service-manifest-v2", () => {
    it("reads collections with lossless repairs: v1 carrying collections, null parts, seed objects", () => {
        const parsed = parseServiceManifest({ version: "service-manifest-v1", forms: null, collections: [CATEGORIES, EVENTS] })!;
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.data.version).toBe("service-manifest-v2");
        const events = collectionsOf(parsed.data).find((collection) => collection.id === "events")!;
        expect(events.seed[0]).toEqual({ key: "monte-cucco", values: [{ field: "title", value: "Monte Cucco" }, { field: "date", value: "2026-12-10" }, { field: "category", value: "escursioni" }, { field: "sold_out", value: null }] });
        expect(formsManifestOf(parsed.data)).toBeUndefined();
    });

    it("returns null when nothing is declared, and issues when a declaration is wrong", () => {
        expect(parseServiceManifest({ version: "service-manifest-v1", forms: null, collections: null })).toBeNull();
        const noTitle = parseServiceManifest({ version: "service-manifest-v2", collections: [{ ...CATEGORIES, fields: [CATEGORIES.fields[1]] }] })!;
        expect(noTitle.success).toBe(false);
        if (!noTitle.success) expect(noTitle.issues.join(" ")).toMatch(/required text field/);
        const danglingRef = parseServiceManifest({ version: "service-manifest-v2", collections: [EVENTS] })!;
        expect(danglingRef.success).toBe(false);
        if (!danglingRef.success) expect(danglingRef.issues.join(" ")).toMatch(/another collection of this manifest/);
        const upperField = parseServiceManifest({ version: "service-manifest-v2", collections: [{ ...CATEGORIES, fields: [{ ...CATEGORIES.fields[0], id: "Name" }] }] })!;
        expect(upperField.success).toBe(false);
    });

    it("keeps forms of a v2 manifest readable by the form runtime as v1", () => {
        const form = {
            id: "contact", kind: "contact", title: "Contatti", purposeKey: "contact-request", submitLabel: "Invia", successMessage: "Grazie!", privacyNoticeRef: "project-default",
            steps: [{ id: "one", title: "Uno", fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }] }],
        };
        const parsed = parseServiceManifest({ version: "service-manifest-v2", forms: [form], collections: [CATEGORIES] })!;
        expect(parsed.success).toBe(true);
        if (parsed.success) expect(formsManifestOf(parsed.data)).toEqual({ version: "service-manifest-v1", forms: [expect.objectContaining({ id: "contact" })] });
    });

    it("is offered to strict providers with every property required", () => {
        expect(SERVICE_MANIFEST_JSON_SCHEMA.required).toEqual(["version", "forms", "collections"]);
    });

    it("becomes a public-read content collection of the store when approved", () => {
        const parsed = parseServiceManifest({ version: "service-manifest-v2", collections: [CATEGORIES, EVENTS] })!;
        if (!parsed.success) throw new Error("invalid");
        const definition = recordCollectionDefinitionSchema.parse(collectionDefinitionFromDeclaration(collectionsOf(parsed.data)[1]!, ["title", "date", "category"]));
        expect(definition).toMatchObject({ id: "events", kind: "content", access: "public_read", titleField: "title" });
        expect(definition.fields.map((field) => [field.key, field.type, field.public])).toEqual([
            ["title", "text", true], ["date", "date", true], ["category", "ref", true], ["sold_out", "boolean", false],
        ]);
    });
});

const query = new Function(`${ANDY_DATA_QUERY_SOURCE}; return andyDataQuery;`)() as (dataset: SiteDataDataset, name: string, query?: unknown, key?: string) => unknown;

const DATASET: SiteDataDataset = {
    collections: {
        categories: { fields: [{ id: "name", type: "text", indexed: false }, { id: "position", type: "number", indexed: true }], records: [{ key: "corsi", name: "Corsi", position: 2 }, { key: "escursioni", name: "Escursioni", position: 1 }] },
        events: {
            fields: [{ id: "title", type: "text", indexed: false }, { id: "date", type: "date", indexed: true }, { id: "category", type: "ref", indexed: true, collection: "categories" }],
            records: [
                { key: "a", title: "A", date: "2026-12-10", category: "escursioni" },
                { key: "b", title: "B", date: "2026-12-03", category: "corsi" },
                { key: "c", title: "C", category: "escursioni" },
                { key: "d", title: "D", date: "2026-12-03T00:00:00.000Z", category: "gone" },
            ],
        },
    },
};

describe("in-memory query (preview and export kit)", () => {
    it("filters, sorts with missing values lowest and creation order on ties, pages with an opaque cursor", () => {
        expect(query(DATASET, "events", { sort: "date" })).toMatchObject({ items: [{ key: "c" }, { key: "b" }, { key: "d" }, { key: "a" }], next: null });
        expect(query(DATASET, "events", { sort: "-date", limit: 2 })).toMatchObject({ items: [{ key: "a" }, { key: "b" }], next: "c2" });
        expect(query(DATASET, "events", { sort: "-date", limit: 2, cursor: "c2" })).toMatchObject({ items: [{ key: "d" }, { key: "c" }], next: null });
        expect(query(DATASET, "events", { where: { category: "escursioni" } })).toMatchObject({ items: [{ key: "a" }, { key: "c" }] });
        // A date filter matches the same instant written either way.
        expect(query(DATASET, "events", { where: { date: "2026-12-03" } })).toMatchObject({ items: [{ key: "b" }, { key: "d" }] });
    });

    it("returns refs as keys, expanded one level, null when the target is not there", () => {
        const page = query(DATASET, "events", { expand: ["category"] }) as { items: Array<Record<string, unknown>> };
        expect(page.items[0]).toEqual({ key: "a", title: "A", date: "2026-12-10", category: { key: "escursioni", name: "Escursioni", position: 1 } });
        expect(page.items[3]!.category).toBeNull();
        expect((query(DATASET, "events", {}) as { items: Array<Record<string, unknown>> }).items[3]!.category).toBeNull();
        expect(query(DATASET, "events", {}, "b")).toEqual({ key: "b", title: "B", date: "2026-12-03", category: "corsi" });
    });

    it("refuses with the codes of the closed list", () => {
        const code = (fn: () => unknown) => { try { fn(); return null; } catch (error) { return (error as { code: string }).code; } };
        expect(code(() => query(DATASET, "nope", {}))).toBe("DATA_COLLECTION_NOT_FOUND");
        expect(code(() => query(DATASET, "events", {}, "zzz"))).toBe("DATA_RECORD_NOT_FOUND");
        expect(code(() => query(DATASET, "events", { where: { title: "A" } }))).toBe("DATA_QUERY_INVALID");
        expect(code(() => query(DATASET, "events", { sort: "category" }))).toBe("DATA_QUERY_INVALID");
        expect(code(() => query(DATASET, "events", { limit: 51 }))).toBe("DATA_QUERY_INVALID");
        expect(code(() => query(DATASET, "events", { cursor: "x" }))).toBe("DATA_QUERY_INVALID");
        expect(code(() => query(DATASET, "events", { expand: ["title"] }))).toBe("DATA_QUERY_INVALID");
    });

    it("applies the same validation as the server's normalizer", () => {
        const fields = DATASET.collections.events!.fields;
        const table: SiteDataQuery[] = [{}, { sort: "date" }, { sort: "-category" }, { where: { category: "x" } }, { where: { title: "A" } }, { limit: 0 }, { cursor: "c0" }, { cursor: "c3" }, { expand: ["category", "category"] }];
        for (const entry of table) {
            const serverOk = normalizeSiteDataQuery(fields, entry).ok;
            let localOk = true;
            try { query(DATASET, "events", entry); } catch { localOk = false; }
            expect([entry, localOk]).toEqual([entry, serverOk]);
        }
    });

    it("reads the public route's query string", () => {
        expect(parseSiteDataQueryString({ limit: "12", sort: "-date", "where.category": "corsi", expand: "category", cursor: "c12" }))
            .toEqual({ limit: 12, sort: "-date", where: { category: "corsi" }, expand: ["category"], cursor: "c12" });
        expect(parseSiteDataQueryString({ other: "1" })).toBeNull();
        expect(parseSiteDataQueryString({ limit: ["1", "2"] })).toBeNull();
    });
});

describe("data module in the runtime", () => {
    const HTML = "<main><div data-andy-list='events'><template><h3 data-andy-field='title'></h3></template></div></main>";

    it("is in the plan when a list, a detail page or Andy.data is used, and only then", () => {
        const plan = resolveAndyRuntimePlan({ sources: [HTML] })!;
        expect(plan.modules.map((module) => module.id)).toEqual(["core", "data"]);
        expect(plan.capabilities).toEqual([{ id: "data" }]);
        expect(runtimePlanSchema.parse(plan)).toEqual(plan);
        expect(resolveAndyRuntimePlan({ sources: ["<p>x</p>", "Andy.data.list('events')"] })!.modules.map((m) => m.id)).toEqual(["core", "data"]);
        expect(resolveAndyRuntimePlan({ sources: ["<section data-andy-record='events'></section>"] })!.modules.map((m) => m.id)).toEqual(["core", "data"]);
        expect(resolveAndyRuntimePlan({ sources: ["<p data-andy-listing>x</p>"] })).toBeNull();
    });

    it("writes the data config only when the plan has the module, and keeps it across a re-delivery", () => {
        const data = { collections: ["events"], base: "/p/ab12cd34/_pf/data" };
        const delivered = applyAndyRuntime(HTML, { delivery: "external-files", data });
        expect(readAndyRuntimeConfig(delivered.html)).toEqual({ version: "andy-config-v1", data });
        expect(readAndyRuntimeConfig(applyAndyRuntime(delivered.html, { delivery: "inline-preview" }).html)?.data).toEqual(data);
        expect(applyAndyRuntime("<p>no lists</p>", { delivery: "external-files", data }).html).toBe("<p>no lists</p>");
    });

    it("ships a module that parses and refuses only with codes from the closed list", () => {
        expect(() => new Function("core", "Andy", ANDY_DATA_SOURCE)).not.toThrow();
        const codes = [...ANDY_DATA_SOURCE.matchAll(/"(DATA_[A-Z_]+)"/g)].map((m) => m[1]!);
        expect(codes.length).toBeGreaterThan(0);
        for (const code of codes) expect(ANDY_ERROR_CODES).toContain(code);
        expect(ANDY_DATA_SOURCE).not.toMatch(/innerHTML/);
    });

    it("teaches lists in a short block that writes no rendering code", () => {
        expect(ANDY_DATA_PROMPT_BLOCK).toContain("data-andy-list=");
        expect(ANDY_DATA_PROMPT_BLOCK).toContain("service-manifest-v2");
        expect(ANDY_DATA_PROMPT_BLOCK).toMatch(/write no fetch and no rendering code/);
        expect(ANDY_DATA_PROMPT_BLOCK.length).toBeLessThan(2_000);
    });
});
