/**
 * Optional accessibility features (docs/specs/ACCESSIBILITY_LAYER_SPEC.md): what the superadmin
 * made available (PlatformConfig.accessibility), what the owner chose (Project.accessibility),
 * and where the visitor companion is supported.
 */
import {
    ARCADE_GAME_PRESET_IDS,
    DEFAULT_ACCESSIBILITY_PLATFORM,
    resolveAccessibilitySwitches,
    type AccessibilityPlatformSettings,
    type ProjectAccessibilityDto,
} from "@andy-code-cat/contracts";
import type { PlatformConfig } from "../../domain/entities/PlatformConfig";
import type { Project } from "../../domain/entities/Project";
import { PRESET_MAP, type ProjectPreset } from "../../domain/entities/ProjectPreset";

export function resolveAccessibilityPlatform(config: Pick<PlatformConfig, "accessibility"> | null | undefined): AccessibilityPlatformSettings {
    return { ...DEFAULT_ACCESSIBILITY_PLATFORM, ...(config?.accessibility ?? {}) };
}

/**
 * The companion goes on scrollable documents only — sites, landing pages, forms, manifestos, no
 * preset — never on Arcade games, full-screen apps, slide decks or print canvases, where a floating
 * panel covers the experience and forced contrast breaks the design (owner decision 2026-12-02).
 */
export function companionSupportedFor(presetId: string | null | undefined, preset?: Pick<ProjectPreset, "outputSpec"> | null): boolean {
    if (presetId && (ARCADE_GAME_PRESET_IDS as readonly string[]).includes(presetId)) return false;
    const spec = (preset ?? (presetId ? PRESET_MAP.get(presetId) : undefined))?.outputSpec;
    if (!spec) return true;
    return (spec.viewportModel ?? "document_scroll") === "document_scroll" && spec.pageModel !== "print_a4" && spec.pageModel !== "slide_deck";
}

export function projectAccessibilityView(
    config: Pick<PlatformConfig, "accessibility"> | null | undefined,
    project: Pick<Project, "presetId" | "accessibility">,
): ProjectAccessibilityDto {
    const platform = resolveAccessibilityPlatform(config);
    const companionSupported = companionSupportedFor(project.presetId);
    return {
        available: { layer: platform.layerAvailable, companion: platform.companionAvailable },
        project: { layer: project.accessibility?.layer === true, companion: project.accessibility?.companion === true },
        companionSupported,
        effective: resolveAccessibilitySwitches({ platform, project: project.accessibility, companionSupported }),
        contrastTarget: platform.contrastTarget,
    };
}
