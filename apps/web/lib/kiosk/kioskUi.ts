/**
 * The kiosk screens' plain logic (docs/specs/KIOSK_MODE.md §5): shelf editing, the editor's prompt,
 * run states and the QR code, kept out of the components so they can be tested on their own.
 */
import { renderSVG } from "uqr";
import { buildArcadeGamePrompt, randomArcadeRecipe } from "@/lib/arcade/arcadeRecipe";

export const KIOSK_IDEA_MAX_CHARS = 300;

/** Move one shelf item a place earlier. */
export function moveItemUp(itemIds: readonly string[], index: number): string[] {
    if (index <= 0 || index >= itemIds.length) return [...itemIds];
    const next = [...itemIds];
    [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
    return next;
}

/** Add or remove a project on the shelf; new items go at the end. */
export function toggleItem(itemIds: readonly string[], projectId: string): string[] {
    return itemIds.includes(projectId) ? itemIds.filter((id) => id !== projectId) : [...itemIds, projectId];
}

/**
 * The prompt of a kiosk creation: the Arcade's own (buildArcadeGamePrompt over a random recipe),
 * with the editor's idea as the player's own idea, or the surprise line without one. The same text
 * an Arcade player would send, through the same background Vibe run on the server.
 */
export function kioskGamePrompt(idea: string, random: () => number = Math.random): string {
    const recipe = randomArcadeRecipe(random);
    const trimmed = idea.trim().slice(0, KIOSK_IDEA_MAX_CHARS);
    return trimmed
        ? buildArcadeGamePrompt({ ...recipe, extra: trimmed })
        : buildArcadeGamePrompt(recipe, { surprise: true });
}

/** queued, done, failed and cancelled are shown as they are; every worker step is "working". */
export function runStatusKey(status: string): "queued" | "working" | "done" | "failed" | "cancelled" {
    return status === "queued" || status === "done" || status === "failed" || status === "cancelled" ? status : "working";
}

/** A QR code of the link as an SVG data URL, drawn in the browser (uqr): no request leaves the page. */
export function kioskQrDataUrl(link: string): string {
    const svg = renderSVG(link, { ecc: "M", border: 2, pixelSize: 8, whiteColor: "white", blackColor: "black" });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
