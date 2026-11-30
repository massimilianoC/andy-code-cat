import { describe, expect, it } from "vitest";
import { readAndyRuntimeConfig } from "@andy-code-cat/contracts";
import { buildPreviewDoc } from "../preview/buildPreviewDoc";
import { ApiError } from "../api/call";
import { approvalRequiredOf, schemaConflictOf } from "../api/siteData";

const HTML = "<!doctype html><html><head></head><body><div data-andy-list='events'><template><p data-andy-field='title'></p></template></div></body></html>";

describe("site data in the workspace preview", () => {
    it("inlines the version's records in the runtime config the frame reads", () => {
        const data = { collections: ["events"], dataset: { collections: { events: { source: "seed" as const, fields: [{ id: "title", type: "text", indexed: false }], records: [{ key: "a", title: "A" }] } } } };
        const { doc } = buildPreviewDoc(HTML, "", "", undefined, { data });
        expect(readAndyRuntimeConfig(doc)?.data).toEqual(data);
        expect(doc).toContain("core.registerModule({\n  id: \"data\"");
    });

    it("keeps the declaration the API left in the document when no records are given", () => {
        const carried = buildPreviewDoc(HTML, "", "", undefined, { data: { collections: ["events"] } }).doc;
        expect(readAndyRuntimeConfig(buildPreviewDoc(carried, "", "").doc)?.data).toEqual({ collections: ["events"] });
    });
});

describe("publish refusals of site data", () => {
    it("reads the collections to approve and the conflicting fields, and nothing else", () => {
        const approval = new ApiError(409, { code: "DATA_COLLECTIONS_NOT_APPROVED", details: { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId: "s1", collections: [{ id: "events" }] } });
        expect(approvalRequiredOf(approval)?.collections).toEqual([{ id: "events" }]);
        expect(schemaConflictOf(approval)).toBeNull();
        const conflict = new ApiError(409, { code: "DATA_SCHEMA_CONFLICT", details: { code: "DATA_SCHEMA_CONFLICT", conflicts: [{ collectionId: "events", field: "date" }] } });
        expect(schemaConflictOf(conflict)?.conflicts).toHaveLength(1);
        expect(approvalRequiredOf(new ApiError(409, { code: "OTHER" }))).toBeNull();
        expect(approvalRequiredOf(new Error("x"))).toBeNull();
    });
});
