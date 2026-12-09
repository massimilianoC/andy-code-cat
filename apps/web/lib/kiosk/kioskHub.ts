/**
 * The owner's kiosk screens in the new interface (docs/specs/KIOSK_MODE.md §12.1, §12.6): the
 * Arcade ▾ menu, the dashboard Kiosk tab and the Kiosk Hub. Plain logic, tested on its own.
 */
import type { KioskDto } from "@andy-code-cat/contracts";
import { isArcadeProject } from "@/lib/arcade/arcadeRecipe";

/** Kiosks the Arcade ▾ menu lists besides Arcade itself. */
export const ARCADE_MENU_RECENT = 5;

/** The Arcade ▾ menu: the default kiosk, then the most recently updated others, newest first. */
export function arcadeMenuEntries(kiosks: readonly KioskDto[], recent = ARCADE_MENU_RECENT): { arcade: KioskDto | null; recent: KioskDto[] } {
    const others = kiosks
        .filter((kiosk) => !kiosk.isDefault)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, recent);
    return { arcade: kiosks.find((kiosk) => kiosk.isDefault) ?? null, recent: others };
}

/**
 * The links to share a kiosk (QR ▾, the Hub's Info): the third-level address `{slug}.{sites host}`
 * when the installation gives one (subdomain mode, KIOSK_MODE.md §6 step B), with the app's
 * `/k/{slug}` as the second link; otherwise `/k/{slug}` alone. Absolute on `origin`.
 */
export function kioskShareLinks(kiosk: Pick<KioskDto, "path" | "publicUrl">, origin: string): { primary: string; app: string | null } | null {
    if (!kiosk.path) return null;
    const app = `${origin}${kiosk.path}`;
    return kiosk.publicUrl ? { primary: kiosk.publicUrl, app } : { primary: app, app: null };
}

/**
 * Where ↗ starts a kiosk in a new tab: Arcade (the default kiosk) at `/arcade`, as the app bar's
 * Arcade button; any other at its address. None for a paused kiosk or one without an address.
 */
export function kioskLaunchHref(kiosk: Pick<KioskDto, "isDefault" | "status" | "path">): string | null {
    if (kiosk.isDefault) return "/arcade";
    return kiosk.status === "active" && kiosk.path ? kiosk.path : null;
}

/**
 * The projects on a kiosk's shelf: hand-picked in order, or every game of the owner (Arcade) but
 * the guest creations still waiting for approval (guests never see those).
 */
export function kioskShelfIds<P extends { id: string; presetId?: string }>(kiosk: Pick<KioskDto, "itemIds" | "pendingItemIds" | "settings">, projects: readonly P[]): string[] {
    if (kiosk.settings.shelfSource !== "allGames") return [...kiosk.itemIds];
    const pending = new Set(kiosk.pendingItemIds);
    return projects.filter((project) => isArcadeProject(project) && !pending.has(project.id)).map((project) => project.id);
}

/**
 * What a kiosk's card and Hub say of it: "online" only when guests can open it (active, with an
 * address); a kiosk without an address is the owner's own ("personal", Arcade before it is published).
 */
export type KioskReach = "online" | "personal" | "paused";

export function kioskReach(kiosk: Pick<KioskDto, "status" | "path">): KioskReach {
    if (kiosk.status === "paused") return "paused";
    return kiosk.path ? "online" : "personal";
}

/**
 * The generators the Hub's Crea section offers: every library generator, but only games for the
 * default kiosk (Arcade), whose own library lists games only — so /arcade never makes a project it
 * would then hide.
 */
export function kioskGeneratorChoices<E extends { generator: { kind: string } }>(kiosk: Pick<KioskDto, "isDefault">, library: readonly E[]): E[] {
    return kiosk.isDefault ? library.filter((entry) => entry.generator.kind === "arcade") : [...library];
}

/** Adds or removes `value`, keeping the canonical order of `order` (settings lists compare as sets). */
export function toggleInOrder<T extends string>(list: readonly T[], value: T, order: readonly T[]): T[] {
    const next = new Set(list);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return order.filter((item) => next.has(item));
}

/** Moves one shelf item a place down (the editor's ▼; ▲ is kioskUi.moveItemUp). */
export function moveItemDown(itemIds: readonly string[], index: number): string[] {
    if (index < 0 || index >= itemIds.length - 1) return [...itemIds];
    const next = [...itemIds];
    [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
    return next;
}

/** What the dashboard opens from a link (`?tab=kiosks&kiosk=<id>|new`): a kiosk's Hub, or the create dialog. */
export type KioskHubTarget = { kioskId: string } | { create: true };

export function parseKioskHubTarget(search: string): KioskHubTarget | null {
    const value = new URLSearchParams(search).get("kiosk");
    if (value === "new") return { create: true };
    return value && /^[a-f0-9]{24}$/.test(value) ? { kioskId: value } : null;
}

export function kioskHubHref(target: KioskHubTarget | null): string {
    if (!target) return "/dashboard?tab=kiosks";
    return `/dashboard?tab=kiosks&kiosk=${"create" in target ? "new" : target.kioskId}`;
}

/** A guest creation waiting for approval, read from the owner's projects (its title and cover). */
export function pendingProjects<P extends { id: string }>(kiosk: Pick<KioskDto, "pendingItemIds">, projects: readonly P[]): Array<{ id: string; project: P | null }> {
    const byId = new Map(projects.map((project) => [project.id, project]));
    return kiosk.pendingItemIds.map((id) => ({ id, project: byId.get(id) ?? null }));
}
