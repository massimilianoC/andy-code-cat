import { describe, expect, it } from "vitest";
import type { BackgroundRunDto } from "@andy-code-cat/contracts";
import { heldPublishOf, noticeLinks } from "../backgroundRunNotices";

const run = (extra: Partial<BackgroundRunDto>): Pick<BackgroundRunDto, "status" | "publishHeld" | "projectId" | "conversationId"> =>
    ({ status: "done", projectId: "p1", conversationId: "c1", ...extra });

describe("a background run held for data approval (D3b)", () => {
    it("is ready, with the link that opens the approval of its version", () => {
        const held = heldPublishOf(run({ publishHeld: { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId: "s1", collections: ["events", "categories"] } }));
        expect(held).toEqual({
            messageKey: "notifications.backgroundRun.heldForApproval",
            collections: "events, categories",
            link: { kind: "approve-data", href: "/workspace/p1?conv=c1&approveData=s1" },
        });
    });

    it("sends a schema conflict to the Workspace, still as ready", () => {
        expect(heldPublishOf(run({ publishHeld: { code: "DATA_SCHEMA_CONFLICT", snapshotId: "s1", collections: ["events"] } }))).toEqual({
            messageKey: "notifications.backgroundRun.heldForConflict",
            collections: "events",
            link: { kind: "workspace", href: "/workspace/p1?conv=c1" },
        });
    });

    it("is nothing special for a published run or a failed one", () => {
        expect(heldPublishOf(run({}))).toBeNull();
        expect(heldPublishOf(run({ status: "failed", publishHeld: { code: "DATA_COLLECTIONS_NOT_APPROVED", snapshotId: "s1", collections: [] } }))).toBeNull();
    });

    it("puts the approval first among the links of the worker's notice", () => {
        expect(noticeLinks({ backgroundRunId: "r1", workspacePath: "/workspace/p1?conv=c1", approveDataPath: "/workspace/p1?conv=c1&approveData=s1", publishHeld: "DATA_COLLECTIONS_NOT_APPROVED" })).toEqual([
            { kind: "approve-data", href: "/workspace/p1?conv=c1&approveData=s1" },
            { kind: "workspace", href: "/workspace/p1?conv=c1" },
        ]);
        expect(noticeLinks({ approveDataPath: "https://elsewhere.example/x", publicUrl: "javascript:alert(1)" })).toEqual([]);
    });
});
