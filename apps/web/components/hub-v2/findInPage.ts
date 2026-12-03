/**
 * "Cerca una funzione" (UI_DESIGN_SYSTEM.md §5 FindInPage): highlights the labels of the current
 * section that contain the query and walks through them. Pure DOM, no state of its own.
 */

const LEAF_SELECTOR = "h2, h3, h4, label, button, th, td, dt, dd, p, span, a, li";
export const FIND_HIT_CLASSES = ["rounded-sm", "bg-warning/25", "outline", "outline-1", "outline-warning/60"];
export const FIND_CURRENT_CLASSES = ["bg-warning/50"];

export const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** True when the text holds the query (case and accents ignored, at least 2 characters). */
export function matches(text: string, query: string): boolean {
    const q = normalize(query.trim());
    return q.length >= 2 && normalize(text).includes(q);
}

export function clearHits(root: ParentNode): void {
    root.querySelectorAll("[data-find-hit]").forEach((node) => {
        node.classList.remove(...FIND_HIT_CLASSES, ...FIND_CURRENT_CLASSES);
        node.removeAttribute("data-find-hit");
    });
}

/** Marks the deepest matching elements and returns them in document order. */
export function markHits(root: HTMLElement, query: string): HTMLElement[] {
    clearHits(root);
    if (normalize(query.trim()).length < 2) return [];
    const candidates = Array.from(root.querySelectorAll<HTMLElement>(LEAF_SELECTOR)).filter(
        (el) => el.offsetParent !== null && matches(el.textContent ?? "", query),
    );
    const hits = candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
    hits.forEach((el) => {
        el.classList.add(...FIND_HIT_CLASSES);
        el.setAttribute("data-find-hit", "");
    });
    return hits;
}

export function focusHit(hits: HTMLElement[], index: number): void {
    hits.forEach((el, i) => {
        if (i === index) el.classList.add(...FIND_CURRENT_CLASSES);
        else el.classList.remove(...FIND_CURRENT_CLASSES);
    });
    hits[index]?.scrollIntoView({ block: "center", behavior: "smooth" });
}
