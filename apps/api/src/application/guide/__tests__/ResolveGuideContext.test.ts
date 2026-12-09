import { describe, expect, it, vi } from "vitest";
import { buildGuidelinesBlock, guideBriefText, mergeGuideMoodboards, ResolveGuideContext, withGuideStyle } from "../ResolveGuideContext";
import { buildCanonicalGenerationBrief } from "../../prompting/buildCanonicalGenerationBrief";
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

describe("a guide made with Vibe (structured brief)", () => {
    const brief = buildCanonicalGenerationBrief({
        businessName: "Forno Rossi",
        presetId: "landing",
        primaryGoal: "Vendere torte su ordinazione con un modulo di prenotazione",
        projectSummary: "Il forno di quartiere della famiglia Rossi, dal 1952",
        audience: "Famiglie di Bologna",
        contentStructure: "Hero, menu delle torte, prenotazione, contatti",
        visualDirection: "Pixel art calda, toni crema e mattone",
        tone: "affettuoso",
        primaryCta: "Prenota la tua torta",
        styleAttributes: ["retro"],
    } as never).content;

    it("passes on identity, theme and style only, never the guide's own content, CTA or structure", () => {
        const text = guideBriefText(brief);
        expect(text).toContain("Brand: Forno Rossi");
        // The concept is the world a kiosk's creations belong to (Sorprendimi, 2026-12-09).
        expect(text).toContain("Il forno di quartiere della famiglia Rossi, dal 1952");
        expect(text).toContain("Famiglie di Bologna");
        expect(text).toContain("Pixel art calda");
        expect(text).toContain("affettuoso");
        expect(text).not.toMatch(/Prenota la tua torta|menu delle torte|modulo di prenotazione|PROJECT BRIEF|landing/);
    });

    it("keeps a plain brief, bounded; drops the CTA from style notes", () => {
        expect(guideBriefText("Sempre Briciola")).toBe("Sempre Briciola");
        expect(guideBriefText("x".repeat(5000)).length).toBeLessThanOrEqual(1201);
        const block = buildGuidelinesBlock("G", moodboard({ styleNotes: "Pixel art — CTA: Prenota ora" }) as never);
        expect(block).toContain("Style notes: Pixel art");
        expect(block).not.toContain("Prenota");
    });
});

describe("withGuideStyle (image prompts)", () => {
    it("fills the project's empty style fields from the guide, never its brief", () => {
        const guide = moodboard({ projectBrief: "Sito del forno", visualTags: ["pixel"], styleNotes: "toni crema" }) as never;
        const merged = withGuideStyle(moodboard({ projectBrief: "Gioco", paletteTags: ["neon"] }) as never, guide);
        expect(merged).toMatchObject({ projectBrief: "Gioco", visualTags: ["pixel"], paletteTags: ["neon"], styleNotes: "toni crema" });
        expect(withGuideStyle(null, guide)?.projectBrief).toBeUndefined();
        expect(withGuideStyle(null, null)).toBeNull();
    });
});

describe("ResolveGuideContext", () => {
    type Row = { id: string; name: string; parentProjectId?: string; kind?: "artifact" | "kiosk" };
    // findByIdForUser never sees a kiosk (projectKinds.ts); findIdentityForUser sees both kinds.
    const projects = (rows: Record<string, Row>) => ({
        findByIdForUser: vi.fn(async (id: string) => (rows[id] && rows[id]!.kind !== "kiosk" ? rows[id] : null)),
        findIdentityForUser: vi.fn(async (id: string) => (rows[id] ? { kind: "artifact", ...rows[id] } : null)),
    });
    const moodboards = { findByProjectId: vi.fn(async () => moodboard({ projectBrief: "Sempre Briciola" })) };

    it("is null without a guide, and when the guide was deleted meanwhile", async () => {
        expect(await new ResolveGuideContext(projects({ p: { id: "p", name: "P" } }) as never, moodboards as never).execute({ userId: "u", projectId: "p" })).toBeNull();
        expect(await new ResolveGuideContext(projects({ p: { id: "p", name: "P", parentProjectId: "gone" } }) as never, moodboards as never).execute({ userId: "u", projectId: "p" })).toBeNull();
    });

    it("returns the guide and its block", async () => {
        const context = await new ResolveGuideContext(projects({ p: { id: "p", name: "P", parentProjectId: "g" }, g: { id: "g", name: "Guida" } }) as never, moodboards as never)
            .execute({ userId: "u", projectId: "p" });
        expect(context).toMatchObject({ guideProjectId: "g", guideName: "Guida", brandProjectIds: ["g"] });
        expect(context?.block).toContain("Brief: Sempre Briciola");
    });

    describe("a kiosk as guide (KIOSK_MODE.md §11)", () => {
        const byProject: Record<string, ReturnType<typeof moodboard> | null> = {
            k: moodboard({ projectId: "k", projectBrief: "Sala giochi del museo", visualTags: ["pixel"] }),
            g: moodboard({ projectId: "g", projectBrief: "Forno Rossi", styleNotes: "toni crema", visualTags: ["flat"], paletteTags: ["neon"] }),
        };
        const kioskMoodboards = { findByProjectId: vi.fn(async (id: string) => byProject[id] ?? null) };

        it("the kiosk's own fields win, its guide project fills the empty ones; brand chain outer first", async () => {
            const context = await new ResolveGuideContext(projects({
                p: { id: "p", name: "P", parentProjectId: "k" },
                k: { id: "k", name: "Sala", kind: "kiosk", parentProjectId: "g" },
                g: { id: "g", name: "Guida" },
            }) as never, kioskMoodboards as never).execute({ userId: "u", projectId: "p" });
            expect(context).toMatchObject({ guideProjectId: "k", guideName: "Sala", brandProjectIds: ["g", "k"] });
            expect(context?.moodboard).toMatchObject({ projectBrief: "Sala giochi del museo", visualTags: ["pixel"], paletteTags: ["neon"], styleNotes: "toni crema" });
            expect(context?.block).toContain("Brief: Sala giochi del museo");
            expect(context?.block).not.toContain("Forno Rossi");
            expect(context?.block).toContain("Style notes: toni crema");
        });

        it("a kiosk without a guide project guides with its own fields only", async () => {
            const context = await new ResolveGuideContext(projects({
                p: { id: "p", name: "P", parentProjectId: "k" },
                k: { id: "k", name: "Sala", kind: "kiosk" },
            }) as never, kioskMoodboards as never).execute({ userId: "u", projectId: "p" });
            expect(context).toMatchObject({ guideProjectId: "k", brandProjectIds: ["k"] });
            expect(context?.block).not.toContain("toni crema");
        });

        it("a kiosk with nothing of its own passes its guide project's guidelines on", async () => {
            const context = await new ResolveGuideContext(projects({
                p: { id: "p", name: "P", parentProjectId: "k" },
                k: { id: "k", name: "Sala", kind: "kiosk", parentProjectId: "g" },
                g: { id: "g", name: "Guida" },
            }) as never, { findByProjectId: vi.fn(async (id: string) => (id === "g" ? byProject.g! : null)) } as never).execute({ userId: "u", projectId: "p" });
            expect(context?.block).toContain("Brief: Forno Rossi");
        });
    });
});

describe("mergeGuideMoodboards", () => {
    it("is either one when the other is missing", () => {
        const one = moodboard({ projectBrief: "x" }) as never;
        expect(mergeGuideMoodboards(one, null)).toBe(one);
        expect(mergeGuideMoodboards(null, one)).toBe(one);
        expect(mergeGuideMoodboards(null, null)).toBeNull();
    });
});

describe("ResolveBrandContext with a guide", () => {
    const asset = (id: string, scope: string, projectId?: string) => ({ id, scope, projectId, role: "brand_tagline", policy: "prefer", valueType: "text", textValue: id, priority: 0 });

    it("orders platform → user → guide → project and marks the guide's entries", async () => {
        const repository = { resolveForContext: vi.fn(async () => [asset("own", "project", "p"), asset("guide", "project", "g"), asset("user", "user"), asset("platform", "platform")]) };
        const context = await new ResolveBrandContext(repository as never).execute({ userId: "u", projectId: "p", guideProjectIds: ["g"] });
        expect(repository.resolveForContext).toHaveBeenCalledWith({ userId: "u", projectId: "p", guideProjectIds: ["g"] });
        expect(context.entries.map((e) => e.id)).toEqual(["platform", "user", "guide", "own"]);
        expect(context.entries.find((e) => e.id === "guide")?.fromGuide).toBe(true);
        expect(context.entries.find((e) => e.id === "own")?.fromGuide).toBeUndefined();
    });

    it("a kiosk's chain: platform → user → kiosk's guide project → kiosk → project", async () => {
        const repository = { resolveForContext: vi.fn(async () => [asset("own", "project", "p"), asset("kiosk", "project", "k"), asset("outer", "project", "g"), asset("user", "user")]) };
        const context = await new ResolveBrandContext(repository as never).execute({ userId: "u", projectId: "p", guideProjectIds: ["g", "k"] });
        expect(context.entries.map((e) => e.id)).toEqual(["user", "outer", "kiosk", "own"]);
        expect(context.entries.filter((e) => e.fromGuide).map((e) => e.id)).toEqual(["outer", "kiosk"]);
    });
});
