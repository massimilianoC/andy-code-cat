export interface SearchEntry {
    kind: "project" | "template";
    id: string;
    label: string;
}

const norm = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Name matches, projects first, words that start with the query before words that contain it. */
export function searchEntries(entries: SearchEntry[], query: string, limit = 8): SearchEntry[] {
    const q = norm(query.trim());
    if (!q) return [];
    return entries
        .map((entry) => {
            const label = norm(entry.label);
            const at = label.indexOf(q);
            if (at < 0) return null;
            const wordStart = at === 0 || /\s|-|_/.test(label[at - 1] ?? "");
            return { entry, score: (entry.kind === "project" ? 0 : 10) + (wordStart ? 0 : 5) + at / 100 };
        })
        .filter((item): item is { entry: SearchEntry; score: number } => item !== null)
        .sort((a, b) => a.score - b.score)
        .slice(0, limit)
        .map((item) => item.entry);
}
