/**
 * Optional accessibility features (docs/specs/ACCESSIBILITY_LAYER_SPEC.md): switches, Layer W in
 * the composed prompt, and the visitor companion in publish/ZIP deliveries only.
 */
import { describe, expect, it, vi } from "vitest";
import { resolveAccessibilitySwitches, DEFAULT_ACCESSIBILITY_PLATFORM } from "@andy-code-cat/contracts";
import type { PreviewSnapshot } from "../../../domain/entities/PreviewSnapshot";
import type { SiteDeployment } from "../../../domain/entities/SiteDeployment";

process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";

const PAGE = "<!DOCTYPE html><html lang=\"it\"><head><title>T</title></head><body><main>Ciao</main></body></html>";

describe("accessibility switches", () => {
    const on = { layerAvailable: true, companionAvailable: true, contrastTarget: "AA" as const, defaultOnNewProjects: false };

    it("a feature applies only when available, chosen and (companion) supported", () => {
        expect(resolveAccessibilitySwitches({ platform: on, project: { layer: true, companion: true }, companionSupported: true })).toEqual({ layer: true, companion: true });
        expect(resolveAccessibilitySwitches({ platform: DEFAULT_ACCESSIBILITY_PLATFORM, project: { layer: true, companion: true }, companionSupported: true })).toEqual({ layer: false, companion: false });
        expect(resolveAccessibilitySwitches({ platform: on, project: {}, companionSupported: true })).toEqual({ layer: false, companion: false });
        expect(resolveAccessibilitySwitches({ platform: on, project: { companion: true }, companionSupported: false }).companion).toBe(false);
    });

    it("a platform default reaches only supported formats; an owner's choice reaches any", () => {
        const game = { platform: on, companionSupported: false };
        expect(resolveAccessibilitySwitches({ ...game, project: { layer: true, companion: true, byDefault: true } })).toEqual({ layer: false, companion: false });
        expect(resolveAccessibilitySwitches({ ...game, project: { layer: true, byDefault: false } }).layer).toBe(true);
        expect(resolveAccessibilitySwitches({ platform: on, companionSupported: true, project: { layer: true, companion: true, byDefault: true } })).toEqual({ layer: true, companion: true });
    });

    it("applies the default to a new project only when the superadmin turned it on, and never fails creation", async () => {
        const { applyAccessibilityDefaults } = await import("../accessibilitySettings");
        const project = { id: "p1", ownerUserId: "u1" };
        const setAccessibility = vi.fn(async () => null);
        await applyAccessibilityDefaults({ platformConfig: { get: async () => ({ accessibility: { defaultOnNewProjects: false } }) as any }, projects: { setAccessibility } }, project);
        expect(setAccessibility).not.toHaveBeenCalled();
        await applyAccessibilityDefaults({ platformConfig: { get: async () => ({ accessibility: { defaultOnNewProjects: true } }) as any }, projects: { setAccessibility } }, project);
        expect(setAccessibility).toHaveBeenCalledWith("p1", "u1", { layer: true, companion: true, byDefault: true });
        await expect(applyAccessibilityDefaults({ platformConfig: { get: async () => { throw new Error("db down"); } }, projects: { setAccessibility } }, project)).resolves.toBeUndefined();
    });

    it("platform defaults are off, partial settings merge over them", async () => {
        const { resolveAccessibilityPlatform } = await import("../accessibilitySettings");
        expect(resolveAccessibilityPlatform(null)).toEqual(DEFAULT_ACCESSIBILITY_PLATFORM);
        expect(resolveAccessibilityPlatform({ accessibility: { layerAvailable: true } })).toEqual({ layerAvailable: true, companionAvailable: false, contrastTarget: "AA", defaultOnNewProjects: false });
    });

    it("the companion is supported on sites, landing pages and forms only", async () => {
        const { companionSupportedFor } = await import("../accessibilitySettings");
        for (const id of ["website", "website-multipage", "landing", "form", "manifesto", null]) expect(companionSupportedFor(id)).toBe(true);
        for (const id of ["videogame", "freerunner", "game3d", "vr-aframe", "slideshow", "keynote", "a4poster"]) expect(companionSupportedFor(id)).toBe(false);
    });
});

describe("Layer W", () => {
    it("states the contrast ratios of the chosen target", async () => {
        const { buildAccessibilityLayer } = await import("../../llm/accessibilityLayer");
        expect(buildAccessibilityLayer("AA")).toContain("at least 4.5:1");
        expect(buildAccessibilityLayer("AAA")).toContain("at least 7:1");
        for (const rule of ["aria-label", "prefers-reduced-motion", ":focus-visible", "skip to content"]) {
            expect(buildAccessibilityLayer()).toContain(rule);
        }
    });

    it("is composed after V and before S when set, and empty otherwise", async () => {
        const { composeSystemPromptWithLayers } = await import("../../llm/systemPromptComposer");
        const { buildAccessibilityLayer } = await import("../../llm/accessibilityLayer");
        const ids = (r: ReturnType<typeof composeSystemPromptWithLayers>) => r.layers.map((l) => l.id);

        const off = composeSystemPromptWithLayers({ skillsLayer: "SKILLS" });
        expect(off.layers.find((l) => l.id === "W")).toMatchObject({ source: "empty", chars: 0 });
        expect(off.composed).not.toContain("LAYER W");

        const on = composeSystemPromptWithLayers({ skillsLayer: "SKILLS", accessibilityLayer: buildAccessibilityLayer() });
        expect(ids(on).indexOf("W")).toBe(ids(on).indexOf("V") + 1);
        expect(ids(on).indexOf("S")).toBe(ids(on).indexOf("W") + 1);
        const w = on.layers.find((l) => l.id === "W")!;
        expect(on.composed.slice(w.span[0], w.span[1])).toContain("LAYER W — ACCESSIBILITY");
        expect(on.composed.indexOf("LAYER W")).toBeLessThan(on.composed.indexOf("SKILLS"));
    });
});

describe("visitor companion (a11y runtime module)", () => {
    const moduleIds = (plan: { modules: { id: string }[] } | undefined) => plan?.modules.map((m) => m.id) ?? [];

    it("is our own small module: valid, offline, within budget", async () => {
        const { ANDY_A11Y_SOURCE, ANDY_RUNTIME_MODULES } = await import("@andy-code-cat/contracts");
        expect(() => new Function("core", "Andy", ANDY_A11Y_SOURCE)).not.toThrow();
        expect(ANDY_A11Y_SOURCE).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|import\(|eval\(/);
        expect(ANDY_A11Y_SOURCE.match(/https?:\/\/[^\s"'`)]+/g) ?? []).toEqual([]);
        const definition = ANDY_RUNTIME_MODULES.find((m) => m.id === "a11y")!;
        expect(Buffer.byteLength(definition.source)).toBeLessThanOrEqual(definition.budgetBytes);
    });

    it("is never picked from the document", async () => {
        const { applyAndyRuntime } = await import("@andy-code-cat/contracts");
        const page = PAGE.replace("Ciao", "a11y andy-a11y Andy.a11y");
        expect(applyAndyRuntime(page, { delivery: "inline-preview", forms: null }).plan).toBeNull();
    });

    it("goes into file deliveries only, never into a preview", async () => {
        const { prepareArtifactServices } = await import("../../platform-runtime/prepareArtifactServices");
        const artifacts = { html: PAGE, css: "", js: "" };

        const preview = prepareArtifactServices({ artifacts, delivery: "inline-preview", accessibilityCompanion: true });
        expect(moduleIds(preview.runtimePlan)).not.toContain("a11y");

        const zip = prepareArtifactServices({ artifacts, delivery: "external-files", transport: "kit", accessibilityCompanion: true });
        expect(moduleIds(zip.runtimePlan)).toContain("a11y");
        expect(zip.runtimeFiles[zip.runtimePlan!.bundle.fileName]).toContain("andy-a11y-v1");

        const plain = prepareArtifactServices({ artifacts, delivery: "external-files", transport: "kit" });
        expect(moduleIds(plain.runtimePlan)).not.toContain("a11y");
    });

    it("publish adds it only when the platform offers it, the owner wants it and the preset supports it", async () => {
        const { PublishProject } = await import("../../use-cases/PublishProject");
        const snapshot: PreviewSnapshot = {
            id: "snapshot-1", projectId: "project-1", conversationId: "c-1", isActive: true,
            artifacts: { html: PAGE, css: "", js: "" }, createdAt: new Date(),
        };
        const publish = async (opts: { available: boolean; wanted: boolean; presetId: string }) => {
            const written = vi.fn(async (_id: string, files: Record<string, string>) => Object.keys(files));
            const deployment: SiteDeployment = {
                id: "d-1", publishId: "abcd1234", projectId: "project-1", userId: "user-1", snapshotId: snapshot.id,
                status: "deploying", url: "/p/abcd1234", filesDeployed: [], createdAt: new Date(), updatedAt: new Date(),
            };
            const useCase = new PublishProject(
                {
                    isCustomSlugTaken: vi.fn(async () => false), findActiveByProjectId: vi.fn(async () => null),
                    isPublishIdTaken: vi.fn(async () => false), create: vi.fn(async () => deployment),
                    updateStatus: vi.fn(async () => ({ ...deployment, status: "live" as const })),
                } as any,
                { findById: vi.fn(async () => snapshot), getActiveForProject: vi.fn(async () => snapshot), getActive: vi.fn(async () => snapshot) } as any,
                { writePublishFiles: written } as any,
                undefined,
                undefined,
                { get: vi.fn(async () => ({ accessibility: { companionAvailable: opts.available } })) } as any,
            );
            await useCase.execute({ projectId: "project-1", userId: "user-1", snapshotId: snapshot.id, presetId: opts.presetId, accessibility: { companion: opts.wanted } });
            const files = written.mock.calls[0]![1] as Record<string, string>;
            return Object.entries(files).some(([name, source]) => name.startsWith("pf-runtime.") && source.includes("andy-a11y-v1"));
        };

        expect(await publish({ available: true, wanted: true, presetId: "landing" })).toBe(true);
        expect(await publish({ available: false, wanted: true, presetId: "landing" })).toBe(false);
        expect(await publish({ available: true, wanted: false, presetId: "landing" })).toBe(false);
        expect(await publish({ available: true, wanted: true, presetId: "videogame" })).toBe(false);
    });
});
