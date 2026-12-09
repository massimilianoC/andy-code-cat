/**
 * The kiosk screens' plain logic (docs/specs/KIOSK_MODE.md §5): shelf editing and the QR code, kept
 * out of the components so they can be tested on their own. The guest page's is in kioskGuest.ts.
 */
import { renderSVG } from "uqr";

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

/** A QR code of the link as an SVG data URL, drawn in the browser (uqr): no request leaves the page. */
export function kioskQrDataUrl(link: string): string {
    const svg = renderSVG(link, { ecc: "M", border: 2, pixelSize: 8, whiteColor: "white", blackColor: "black" });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
