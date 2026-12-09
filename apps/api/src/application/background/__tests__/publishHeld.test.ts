import { describe, expect, it, vi } from "vitest";
import { siteDataError } from "../../siteData/SiteDataCollections";

process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";

describe("a publish held for the owner's data decision (D3b)", () => {
    it("holds the run on the two site-data refusals, with the collections concerned", async () => {
        const { publishHeldBy } = await import("../VibeBackgroundRunSteps");
        const approval = siteDataError("DATA_COLLECTIONS_NOT_APPROVED", "approve", { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId: "s1", collections: [{ id: "categories" }, { id: "events" }] });
        expect(publishHeldBy(approval, "s1")).toEqual({ code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId: "s1", collections: ["categories", "events"] });
        const conflict = siteDataError("DATA_SCHEMA_CONFLICT", "conflict", { code: "DATA_SCHEMA_CONFLICT", conflicts: [{ collectionId: "events", field: "date" }, { collectionId: "events", field: "seats" }] });
        expect(publishHeldBy(conflict, "s1")).toEqual({ code: "DATA_SCHEMA_CONFLICT", snapshotId: "s1", collections: ["events"] });
    });

    it("publishes nothing when the starter held publishing (a kiosk guest's creation awaiting approval)", async () => {
        const { VibeBackgroundRunSteps } = await import("../VibeBackgroundRunSteps");
        const publish = vi.fn();
        const findActive = vi.fn();
        const steps = new VibeBackgroundRunSteps({
            publishProject: { execute: publish },
            deployments: { findActiveByProjectId: findActive },
            projects: { findByIdForUser: vi.fn() },
        } as unknown as ConstructorParameters<typeof VibeBackgroundRunSteps>[0]);
        const run = { id: "r1", userId: "u1", projectId: "p1", input: { prompt: "x", publish: false }, outputs: { snapshot: { snapshotId: "s1" } } };
        const outputs = await steps.execute("publishing", { run, workerId: "w", signal: new AbortController().signal } as never);
        expect(outputs).toEqual({});
        expect(publish).not.toHaveBeenCalled();
        expect(findActive).not.toHaveBeenCalled();
    });

    it("lets every other publish error fail the run", async () => {
        const { publishHeldBy } = await import("../VibeBackgroundRunSteps");
        expect(publishHeldBy(Object.assign(new Error("x"), { code: "UNRESOLVED_MEDIA_PLACEHOLDER" }), "s1")).toBeNull();
        expect(publishHeldBy(new Error("boom"), "s1")).toBeNull();
    });
});
