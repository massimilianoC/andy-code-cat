/**
 * Tab ids of the Project Hub (docs/specs/PROJECT_HUB_SPEC.md §2) and the `?hub=` query value that
 * carries them in the workspace URL ("dati.moduli"). Pure, so it is tested without a DOM.
 */

// Order chosen by the owner (2026-12-01): what the project is, how it is briefed, what it collects,
// how it is used, and its media last. SEO of the published site (SEO_PUBLISHED_SITES.md) follows.
export const HUB_TABS = ["info", "brief", "dati", "analytics", "media", "seo"] as const;
/**
 * Sections only the new interface shows (UI_DESIGN_SYSTEM.md §7.1): "costi" is the one home of the
 * project's costs and request log. The classic tab bar keeps HUB_TABS.
 */
export const HUB_V2_ONLY_TABS = ["costi"] as const;
export const ALL_HUB_TABS = [...HUB_TABS, ...HUB_V2_ONLY_TABS] as const;
export type HubTab = (typeof ALL_HUB_TABS)[number];

export const HUB_SUBTABS = {
    dati: ["moduli", "arcade", "record", "export"],
} as const satisfies Partial<Record<HubTab, readonly string[]>>;

export interface HubLocation {
    tab: HubTab;
    sub?: string;
}

export const DEFAULT_HUB_LOCATION: HubLocation = { tab: "info" };

function subtabsOf(tab: HubTab): readonly string[] | undefined {
    return (HUB_SUBTABS as Partial<Record<HubTab, readonly string[]>>)[tab];
}

/** The sub-tab to show: the given one when valid for the tab, else the tab's first, else none. */
export function resolveSubtab(tab: HubTab, sub?: string | null): string | undefined {
    const subs = subtabsOf(tab);
    if (!subs) return undefined;
    return sub && subs.includes(sub) ? sub : subs[0];
}

/** "dati.moduli" → { tab: "dati", sub: "moduli" }; anything unknown falls back to INFO. */
export function parseHubParam(value: string | null | undefined): HubLocation {
    if (!value) return DEFAULT_HUB_LOCATION;
    const [rawTab, rawSub] = value.split(".", 2);
    const tab = (ALL_HUB_TABS as readonly string[]).includes(rawTab) ? (rawTab as HubTab) : DEFAULT_HUB_LOCATION.tab;
    const sub = resolveSubtab(tab, rawSub);
    return sub ? { tab, sub } : { tab };
}

export function formatHubParam(location: HubLocation): string {
    const sub = resolveSubtab(location.tab, location.sub);
    return sub ? `${location.tab}.${sub}` : location.tab;
}

/** Capabilities of the project data store shown in each DATI sub-tab. */
export const DATA_SUBTAB_CAPABILITIES: Record<"moduli" | "arcade" | "record", readonly string[]> = {
    moduli: ["forms"],
    arcade: ["leaderboard", "arcade_saves"],
    record: ["records"],
};
