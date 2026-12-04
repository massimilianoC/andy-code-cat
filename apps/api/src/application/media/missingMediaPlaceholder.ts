import type { LlmStructuredArtifacts } from "@andy-code-cat/contracts";
import { extractMediaPlaceholderKeys, replaceMediaPlaceholders } from "./replaceMediaPlaceholders";

/**
 * A neutral image (light panel, picture outline) for a media key no source could fill. Plain SVG
 * data URI with no quotes or parentheses once encoded, so it is valid in an <img src> and in an
 * unquoted CSS url(...) alike.
 */
const SVG = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">',
    "<title>Immagine da scegliere</title>",
    '<rect width="400" height="300" fill="#e7e5e4"/>',
    '<g fill="none" stroke="#a8a29e" stroke-width="6" stroke-linejoin="round">',
    '<rect x="150" y="105" width="100" height="80" rx="8"/>',
    '<path d="M160 175l28-30 20 20 14-12 18 22"/>',
    "</g>",
    '<circle cx="225" cy="128" r="8" fill="#a8a29e"/>',
    "</svg>",
].join("");

export const MISSING_MEDIA_PLACEHOLDER_URL = `data:image/svg+xml,${encodeURIComponent(SVG)}`;

/**
 * Missing images never break a generation (owner, 2026-12-04): every asset://media/<key> still in
 * the artifact after media resolution becomes the neutral placeholder. The element keeps its
 * data-media-key (set by replaceMediaPlaceholders), so Modifica can choose the real image later.
 */
export function fillMissingMedia<T extends Pick<LlmStructuredArtifacts, "html" | "css">>(artifacts: T): { artifacts: T; filledKeys: string[] } {
    const keys = extractMediaPlaceholderKeys(artifacts);
    if (keys.length === 0) return { artifacts, filledKeys: [] };
    const { artifacts: filled } = replaceMediaPlaceholders(
        artifacts as unknown as LlmStructuredArtifacts,
        new Map(keys.map((key) => [key, MISSING_MEDIA_PLACEHOLDER_URL])),
    );
    return { artifacts: { ...artifacts, html: filled.html, css: filled.css }, filledKeys: keys };
}
