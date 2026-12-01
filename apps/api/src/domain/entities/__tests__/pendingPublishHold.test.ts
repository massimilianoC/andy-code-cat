import { describe, expect, it } from "vitest";
import { pendingPublishHold } from "../BackgroundRun";

const held = { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId: "s-1", collections: ["products"] } as never;
const publish = { deploymentId: "d", publishId: "abcdef12", publicUrl: "/p/abcdef12" };

describe("pendingPublishHold", () => {
    it("reports a hold while nothing was published", () => {
        expect(pendingPublishHold({ publishHeld: held })).toBe(held);
    });

    it("forgets the hold once a later attempt published the site", () => {
        expect(pendingPublishHold({ publishHeld: held, publish })).toBeUndefined();
    });
});
