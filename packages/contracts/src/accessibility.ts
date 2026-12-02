import { z } from "zod";

/**
 * Optional accessibility features (docs/specs/ACCESSIBILITY_LAYER_SPEC.md).
 *
 * Two switches at two levels: the superadmin makes each feature AVAILABLE on the platform (off by
 * default); the project owner then turns it on for a project. The layer is a block of WCAG 2.1 AA
 * rules added to the system prompt (Layer W); the companion is a visitor-side accessibility panel
 * (contrast, text size, spacing, readable font, stop animations) that the platform adds to the
 * published site and the ZIP of document presets. Neither is a conformance certification.
 */

/** Contrast target of the layer: WCAG 2.1 AA (4.5:1 / 3:1) or the stricter AAA contrast (7:1 / 4.5:1). */
export const accessibilityContrastTargets = ["AA", "AAA"] as const;
export type AccessibilityContrastTarget = (typeof accessibilityContrastTargets)[number];

export const accessibilityPlatformSchema = z.object({
    layerAvailable: z.boolean(),
    companionAvailable: z.boolean(),
    contrastTarget: z.enum(accessibilityContrastTargets),
}).strict();

export type AccessibilityPlatformSettings = z.infer<typeof accessibilityPlatformSchema>;

export const DEFAULT_ACCESSIBILITY_PLATFORM: AccessibilityPlatformSettings = {
    layerAvailable: false,
    companionAvailable: false,
    contrastTarget: "AA",
};

export const projectAccessibilitySchema = z.object({
    layer: z.boolean().optional(),
    companion: z.boolean().optional(),
}).strict();

export type ProjectAccessibilitySettings = z.infer<typeof projectAccessibilitySchema>;

/** GET/PUT /v1/projects/:projectId/accessibility. */
export interface ProjectAccessibilityDto {
    /** What the superadmin made available. */
    available: { layer: boolean; companion: boolean };
    /** What the owner chose for this project. */
    project: { layer: boolean; companion: boolean };
    /** The companion only goes on sites, landing pages and forms (not games, slides, posters). */
    companionSupported: boolean;
    /** What applies: available AND chosen (AND supported for the companion). */
    effective: { layer: boolean; companion: boolean };
    contrastTarget: AccessibilityContrastTarget;
}

/** Effective switches: a feature applies only when the platform offers it and the project wants it. */
export function resolveAccessibilitySwitches(input: {
    platform: AccessibilityPlatformSettings;
    project?: ProjectAccessibilitySettings | null;
    companionSupported: boolean;
}): { layer: boolean; companion: boolean } {
    return {
        layer: input.platform.layerAvailable && input.project?.layer === true,
        companion: input.platform.companionAvailable && input.project?.companion === true && input.companionSupported,
    };
}
