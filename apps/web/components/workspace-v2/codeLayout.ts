/**
 * Where the code opens in the new workspace: "below" (preview on top, code drawer underneath),
 * "side" (code next to the preview) or "full" (code replaces the preview). Below and side are the
 * workspace's split mode, with a vertical or horizontal orientation.
 */
export type CodeLayout = "below" | "side" | "full";

export const CODE_LAYOUTS: readonly CodeLayout[] = ["below", "side", "full"];
export const CODE_LAYOUT_STORAGE_KEY = "andy.workspace.codeLayout.v1";
/** Code opens next to the preview until the person picks another position (owner, 2026-12-04). */
export const CODE_LAYOUT_DEFAULT: CodeLayout = "side";

export function parseCodeLayout(raw: string | null | undefined): CodeLayout {
    return CODE_LAYOUTS.includes(raw as CodeLayout) ? (raw as CodeLayout) : CODE_LAYOUT_DEFAULT;
}

/** The layout on screen, from the split flag and the preferred split orientation. */
export function currentCodeLayout(splitMode: boolean, preferred: CodeLayout): CodeLayout {
    if (!splitMode) return "full";
    return preferred === "below" ? "below" : "side";
}

export function splitOrientation(layout: CodeLayout): "vertical" | "horizontal" {
    return layout === "below" ? "vertical" : "horizontal";
}
