/**
 * "Esperto" menu: the ten templates this user reaches for most, so a new project starts in one
 * click. Usage is counted from the user's own projects (their presetId); templates never used
 * fill the remaining places in catalog order. The blank preset is not a template here: it has its
 * own entry ("Nuovo progetto vuoto").
 */

export interface TemplateLike {
    id: string;
    label: string;
    icon?: string;
    sortOrder?: number;
    isActive?: boolean;
}

export interface TopTemplate {
    id: string;
    label: string;
    icon?: string;
    /** Projects of this user made from the template. */
    uses: number;
}

export const BLANK_PRESET_ID = "neutral";

export function topTemplates(
    presets: TemplateLike[],
    projects: Array<{ presetId?: string }>,
    limit = 10,
): TopTemplate[] {
    const uses = new Map<string, number>();
    for (const project of projects) {
        if (project.presetId) uses.set(project.presetId, (uses.get(project.presetId) ?? 0) + 1);
    }
    return presets
        .filter((preset) => preset.id !== BLANK_PRESET_ID && preset.isActive !== false)
        .map((preset, index) => ({ preset, index, count: uses.get(preset.id) ?? 0 }))
        .sort(
            (a, b) =>
                b.count - a.count ||
                (a.preset.sortOrder ?? 999) - (b.preset.sortOrder ?? 999) ||
                a.index - b.index,
        )
        .slice(0, limit)
        .map(({ preset, count }) => ({ id: preset.id, label: preset.label, icon: preset.icon, uses: count }));
}
