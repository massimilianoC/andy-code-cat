import type { MediaItem } from "@/components/media";

/**
 * A readable name for an image of the page: its alt text, else the file name from the URL.
 * Returns null for embedded (data:/blob:) images without alt — the caller shows a generic label.
 */
export function mediaItemName(item: Pick<MediaItem, "alt" | "src">): string | null {
    const alt = (item.alt ?? "").trim();
    if (alt) return alt;
    const src = (item.src ?? "").trim();
    if (!src || /^(data|blob):/i.test(src)) return null;
    const path = src.split(/[?#]/)[0].replace(/\/+$/, "");
    const last = path.slice(path.lastIndexOf("/") + 1);
    if (!last) return null;
    try {
        return decodeURIComponent(last);
    } catch {
        return last;
    }
}
