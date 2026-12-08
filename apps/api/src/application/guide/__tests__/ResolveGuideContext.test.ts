import { describe, expect, it, vi } from "vitest";
import { buildGuidelinesBlock, ResolveGuideContext } from "../ResolveGuideContext";
import { ResolveBrandContext } from "../../use-cases/ResolveBrandContext";

const moodboard = (fields: Record<string, unknown>) => ({ id: "m", projectId: "g", userId: "u", inheritFromUser: false, createdAt: new Date(), updatedAt: new Date(), ...fields });

describe("buildGuidelinesBlock", () => {
    it("says nothing when the guide's moodboard says nothing", () => {
        expect(buildGuidelinesBlock("Guida", null)).toBe("");
        expect(buildGuidelinesBlock("Guida", moodboard({ projectBrief: "  " }) as never)).toBe("");
    });

    it("states brief, audience, notes and tags, under the guide's name (quotes and newlines removed)", () => {
        const block = buildGuidelinesBlock('Forno "Rossi"\nX', moodboard({ projectBrief: "Sempre Briciola", targetBusiness: "famiglie", styleNotes: "pixel art", eraTags: ["bauhaus"] }) as never);
        expect(block.split("\n")[0]).toBe('## GUIDELINES (from the guide project "Forno  Rossi  X")');
        expect(block).toContain("Brief: Sempre Briciola");
        expect(block).toContain("Audience: famiglie");
        expect(block).toContain("Style notes: pixel art");
        expect(block).toContain("Era / Movement:");
    });
});

describe("ResolveGuideContext", () => {
    const projects = (rows: Record<string, { id: string; name: string; parentProjectId?: string }>) => ({ findByIdForUser: vi.fn(async (id: string) => rows[id] ?? null) });
    const moodboards = { findByProjectId: vi.fn(async () => moodboard({ projectBrief: "Sempre Briciola" })) };

    it("is null without a guide, and when the guide was deleted meanwhile", async () => {
        expect(await new ResolveGuideContext(projects({ p: { id: "p", name: "P" } }) as never, moodboards as never).execute({ userId: "u", projectId: "p" })).toBeNull();
        expect(await new ResolveGuideContext(projects({ p: { id: "p", name: "P", parentProjectId: "gone" } }) as never, moodboards as never).execute({ userId: "u", projectId: "p" })).toBeNull();
    });

    it("returns the guide and its block", async () => {
        const context = await new ResolveGuideContext(projects({ p: { id: "p", name: "P", parentProjectId: "g" }, g: { id: "g", name: "Guida" } }) as never, moodboards as never)
            .execute({ userId: "u", projectId: "p" });
        expect(context).toMatchObject({ guideProjectId: "g", guideName: "Guida" });
        expect(context?.block).toContain("Brief: Sempre Briciola");
    });
});

describe("ResolveBrandContext with a guide", () => {
    it("orders platform → user → guide → project and marks the guide's entries", async () => {
        const asset = (id: string, scope: string, projectId?: string) => ({ id, scope, projectId, role: "brand_tagline", policy: "prefer", valueType: "text", textValue: id, priority: 0 });
        const repository = { resolveForContext: vi.fn(async () => [asset("own", "project", "p"), asset("guide", "project", "g"), asset("user", "user"), asset("platform", "platform")]) };
        const context = await new ResolveBrandContext(repository as never).execute({ userId: "u", projectId: "p", guideProjectId: "g" });
        expect(repository.resolveForContext).toHaveBeenCalledWith({ userId: "u", projectId: "p", guideProjectId: "g" });
        expect(context.entries.map((e) => e.id)).toEqual(["platform", "user", "guide", "own"]);
        expect(context.entries.find((e) => e.id === "guide")?.fromGuide).toBe(true);
        expect(context.entries.find((e) => e.id === "own")?.fromGuide).toBeUndefined();
    });
});
