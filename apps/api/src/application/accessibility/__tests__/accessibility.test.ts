/**
 * Optional accessibility features (docs/specs/ACCESSIBILITY_LAYER_SPEC.md): switches, Layer W in
 * the composed prompt, and the visitor companion in publish/ZIP deliveries only.
 */
import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { resolveAccessibilitySwitches, DEFAULT_ACCESSIBILITY_PLATFORM } from "@andy-code-cat/contracts";
import type { PreviewSnapshot } from "../../../domain/entities/PreviewSnapshot";
import type { SiteDeployment } from "../../../domain/entities/SiteDeployment";

process.env.MONGODB_URI ??= "mongodb://localhost:27017/test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret";

const PAGE = "<!DOCTYPE html><html lang=\"it\"><head><title>T</title></head><body><main>Ciao</main></body></html>";

describe("accessibility switches", () => {
    const on = { layerAvailable: true, companionAvailable: true, contrastTarget: "AA" as const };

    it("a feature applies only when available, chosen and (companion) supported", () => {
        expect(resolveAccessibilitySwitches({ platform: on, project: { layer: true, companion: true }, companionSupported: true })).toEqual({ layer: true, companion: true });
        expect(resolveAccessibilitySwitches({ platform: DEFAULT_ACCESSIBILITY_PLATFORM, project: { layer: true, companion: true }, companionSupported: true })).toEqual({ layer: false, companion: false });
        expect(resolveAccessibilitySwitches({ platform: on, project: {}, companionSupported: true })).toEqual({ layer: false, companion: false });
        expect(resolveAccessibilitySwitches({ platform: on, project: { companion: true }, companionSupported: false }).companion).toBe(false);
    });

    it("platform defaults are off, partial settings merge over them", async () => {
        const { resolveAccessibilityPlatform } = await import("../accessibilitySettings");
        expect(resolveAccessibilityPlatform(null)).toEqual(DEFAULT_ACCESSIBILITY_PLATFORM);
        expect(resolveAccessibilityPlatform({ accessibility: { layerAvailable: true } })).toEqual({ layerAvailable: true, companionAvailable: false, contrastTarget: "AA" });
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

describe("visitor companion", () => {
    it("the vendored file is MIT, offline and content-addressed", async () => {
        const companion = await import("../../platform-runtime/a11yCompanion.generated");
        expect(companion.A11Y_COMPANION_UPSTREAM).toBe("sienna-accessibility@2.1.0");
        expect(companion.A11Y_COMPANION_SOURCE).toContain("Permission is hereby granted, free of charge");
        expect(createHash("sha256").update(companion.A11Y_COMPANION_SOURCE).digest("hex")).toBe(companion.A11Y_COMPANION_SHA256);
        expect(companion.A11Y_COMPANION_FILE).toBe(`andy-a11y.${companion.A11Y_COMPANION_SHA256.slice(0, 12)}.js`);
        const code = companion.A11Y_COMPANION_SOURCE.slice(companion.A11Y_COMPANION_SOURCE.indexOf("*/") + 2);
        expect(code.match(/https?:\/\/[^\s"'`)]+/g)?.filter((url) => !url.startsWith("http://www.w3.org/2000/svg")) ?? []).toEqual([]);
    });

    it("is linked once before </body>, and removed when off", async () => {
        const { applyAccessibilityCompanion } = await import("../../platform-runtime/prepareArtifactServices");
        const { A11Y_COMPANION_FILE } = await import("../../platform-runtime/a11yCompanion.generated");
        const once = applyAccessibilityCompanion(PAGE, true);
        const twice = applyAccessibilityCompanion(once.html, true);
        expect(twice.html).toBe(once.html);
        expect(once.html.split(A11Y_COMPANION_FILE).length - 1).toBe(1);
        expect(once.html.indexOf(A11Y_COMPANION_FILE)).toBeLessThan(once.html.indexOf("</body>"));
        expect(Object.keys(once.files)).toEqual([A11Y_COMPANION_FILE]);

        const off = applyAccessibilityCompanion(once.html, false);
        expect(off.html).toBe(PAGE);
        expect(off.files).toEqual({});
    });

    it("goes into file deliveries only, never into a preview", async () => {
        const { prepareArtifactServices } = await import("../../platform-runtime/prepareArtifactServices");
        const { A11Y_COMPANION_FILE } = await import("../../platform-runtime/a11yCompanion.generated");
        const artifacts = { html: PAGE, css: "", js: "" };

        const preview = prepareArtifactServices({ artifacts, delivery: "inline-preview", accessibilityCompanion: true });
        expect(preview.artifacts.html).not.toContain("andy-a11y");
        expect(preview.runtimeFiles[A11Y_COMPANION_FILE]).toBeUndefined();

        const zip = prepareArtifactServices({ artifacts, delivery: "external-files", transport: "kit", accessibilityCompanion: true });
        expect(zip.artifacts.html).toContain(`src="${A11Y_COMPANION_FILE}"`);
        expect(zip.runtimeFiles[A11Y_COMPANION_FILE]).toBeTruthy();

        const plain = prepareArtifactServices({ artifacts, delivery: "external-files", transport: "kit" });
        expect(plain.artifacts.html).not.toContain("andy-a11y");
    });

    it("publish adds it only when the platform offers it, the owner wants it and the preset supports it", async () => {
        const { PublishProject } = await import("../../use-cases/PublishProject");
        const { A11Y_COMPANION_FILE } = await import("../../platform-runtime/a11yCompanion.generated");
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
            return written.mock.calls[0]![1] as Record<string, string>;
        };

        const withCompanion = await publish({ available: true, wanted: true, presetId: "landing" });
        expect(withCompanion[A11Y_COMPANION_FILE]).toBeTruthy();
        expect(withCompanion["index.html"]).toContain(`src="${A11Y_COMPANION_FILE}"`);

        for (const opts of [
            { available: false, wanted: true, presetId: "landing" },
            { available: true, wanted: false, presetId: "landing" },
            { available: true, wanted: true, presetId: "videogame" },
        ]) {
            const files = await publish(opts);
            expect(files[A11Y_COMPANION_FILE]).toBeUndefined();
            expect(files["index.html"]).not.toContain("andy-a11y");
        }
    });
});
