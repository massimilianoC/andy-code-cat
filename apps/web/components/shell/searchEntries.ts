export interface SearchEntry {
    /** "admin": a Superadmin section; its id is the section's href. */
    kind: "project" | "template" | "admin";
    id: string;
    label: string;
    /** Extra words that also find the entry (ranked after name matches). */
    keywords?: string;
}

const KIND_RANK: Record<SearchEntry["kind"], number> = { project: 0, template: 10, admin: 10 };

const norm = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Name matches, projects first, words that start with the query before words that contain it. */
export function searchEntries(entries: SearchEntry[], query: string, limit = 8): SearchEntry[] {
    const q = norm(query.trim());
    if (!q) return [];
    return entries
        .map((entry) => {
            const label = norm(entry.label);
            const at = label.indexOf(q);
            if (at < 0) {
                // Keyword-only matches come after every name match.
                return entry.keywords && norm(entry.keywords).includes(q) ? { entry, score: 100 + KIND_RANK[entry.kind] } : null;
            }
            const wordStart = at === 0 || /\s|-|_/.test(label[at - 1] ?? "");
            return { entry, score: KIND_RANK[entry.kind] + (wordStart ? 0 : 5) + at / 100 };
        })
        .filter((item): item is { entry: SearchEntry; score: number } => item !== null)
        .sort((a, b) => a.score - b.score)
        .slice(0, limit)
        .map((item) => item.entry);
}
