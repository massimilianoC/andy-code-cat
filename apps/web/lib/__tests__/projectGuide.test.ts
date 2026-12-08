import { describe, expect, it } from "vitest";
import { guideCandidates, guideChildren, validGuideId } from "../projectGuide";

const projects = [
    { id: "a" },
    { id: "b", parentProjectId: "a" },
    { id: "c", parentProjectId: "a" },
    { id: "d" },
];

describe("guide projects", () => {
    it("counts the projects that use a project as their guide", () => {
        expect(guideChildren(projects, "a").map((p) => p.id)).toEqual(["b", "c"]);
        expect(guideChildren(projects, "d")).toEqual([]);
    });

    it("offers neither the project itself nor a project that has a guide of its own", () => {
        expect(guideCandidates(projects, "d").map((p) => p.id)).toEqual(["a"]);
        expect(guideCandidates(projects, "b").map((p) => p.id)).toEqual(["a", "d"]);
        expect(guideCandidates(projects).map((p) => p.id)).toEqual(["a", "d"]);
    });

    it("keeps a stored guide only while it is still a candidate", () => {
        const candidates = guideCandidates(projects);
        expect(validGuideId("a", candidates)).toBe("a");
        expect(validGuideId("b", candidates)).toBeNull(); // has a guide of its own now
        expect(validGuideId("gone", candidates)).toBeNull(); // deleted
        expect(validGuideId(null, candidates)).toBeNull();
    });
    it("never offers a leftover Vibe draft as a guide", () => {
        const offered = guideCandidates([{ id: "a", name: "Forno Rossi" }, { id: "d", name: "Vibe draft — Create a game" }]);
        expect(offered.map((p) => p.id)).toEqual(["a"]);
    });
});
