/**
 * Where the floating canvas dock sits. Locked (the default) it is pinned bottom-centre of the
 * preview panel; unlocked it can be dragged, and the last position is remembered. Positions are
 * pixels from the panel's top-left corner, always clamped so the whole dock stays inside the panel.
 */
export type DockPlacement = { locked: boolean; x: number | null; y: number | null };

export const DOCK_STORAGE_KEY = "andy.workspace.dock.v1";
export const DOCK_DEFAULT: DockPlacement = { locked: true, x: null, y: null };
/** Gap kept between the dock and the panel edges. */
export const DOCK_MARGIN = 8;

type Size = { width: number; height: number };

export function parseDockPlacement(raw: string | null | undefined): DockPlacement {
    if (!raw) return DOCK_DEFAULT;
    try {
        const value = JSON.parse(raw) as Partial<DockPlacement>;
        const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : null);
        const x = num(value.x);
        const y = num(value.y);
        return { locked: value.locked !== false, x: x !== null && y !== null ? x : null, y: x !== null && y !== null ? y : null };
    } catch {
        return DOCK_DEFAULT;
    }
}

export function serializeDockPlacement(placement: DockPlacement): string {
    return JSON.stringify(placement);
}

/** Keeps the dock fully inside the panel; when the panel is smaller than the dock, sticks to the margin. */
export function clampDock(pos: { x: number; y: number }, dock: Size, panel: Size, margin = DOCK_MARGIN): { x: number; y: number } {
    const clamp = (value: number, max: number) => Math.round(Math.min(Math.max(value, margin), Math.max(margin, max - margin)));
    return { x: clamp(pos.x, panel.width - dock.width), y: clamp(pos.y, panel.height - dock.height) };
}

/** The free position to show, or null when the dock sits at its default bottom-centre spot. */
export function freeDockPosition(placement: DockPlacement): { x: number; y: number } | null {
    if (placement.locked || placement.x === null || placement.y === null) return null;
    return { x: placement.x, y: placement.y };
}
