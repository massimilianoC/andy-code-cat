import { describe, expect, it } from "vitest";
import type { BackgroundRunDto } from "@andy-code-cat/contracts";
import { activeRunsByProject } from "../backgroundRunNotices";

const run = (id: string, projectId: string, status: string, kind = "vibe") => ({ id, projectId, status, kind }) as unknown as BackgroundRunDto;

describe("activeRunsByProject (the 'Andy is working' badge on the dashboard cards)", () => {
    it("maps each project to its run in flight, the newest when there are two, and skips finished runs", () => {
        const byProject = activeRunsByProject([
            run("r3", "p1", "generating", "turn"),
            run("r2", "p1", "queued"),
            run("r1", "p2", "done"),
            run("r0", "p3", "failed"),
        ]);
        expect([...byProject.keys()]).toEqual(["p1"]);
        expect(byProject.get("p1")?.id).toBe("r3");
    });
});
