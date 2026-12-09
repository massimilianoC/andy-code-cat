import type { GeneratorConfig } from "@andy-code-cat/contracts";
import { ARCADE_GENERATOR } from "@/lib/arcade/arcadeRecipe";
import { SITE_GENERATOR } from "./site";
import { SLIDES_GENERATOR } from "./slides";

/**
 * The generator library (docs/specs/KIOSK_MODE.md §12.7): one ready generator per category, all
 * `GeneratorConfig` data. A kiosk picks one and keeps a copy of its own (reelEditor.ts); the
 * library itself is never edited. New categories are data, not code.
 */
export const GENERATOR_CATEGORIES = ["games", "sites", "slides"] as const;
export type GeneratorCategory = (typeof GENERATOR_CATEGORIES)[number];

export interface LibraryGenerator {
    category: GeneratorCategory;
    generator: GeneratorConfig;
}

export const GENERATOR_LIBRARY: readonly LibraryGenerator[] = [
    { category: "games", generator: ARCADE_GENERATOR },
    { category: "sites", generator: SITE_GENERATOR },
    { category: "slides", generator: SLIDES_GENERATOR },
];

/** The library generator a kiosk's copy comes from. A kiosk without a copy uses Arcade's (§12.8). */
export function librarySourceOf(copy: GeneratorConfig | null): LibraryGenerator | null {
    if (!copy) return GENERATOR_LIBRARY[0]!;
    return GENERATOR_LIBRARY.find((entry) => entry.generator.id === copy.id) ?? null;
}
