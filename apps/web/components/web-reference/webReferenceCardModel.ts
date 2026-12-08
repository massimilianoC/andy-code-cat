/**
 * What the web-reference card shows, computed from the server's summary (docs/specs/WEB_REFERENCE_MODULE.md
 * §7). Pure. The server already validated every value; the card checks colours once more because a
 * colour is drawn, not only printed.
 */
import type { WebReferenceSummaryDto } from "@andy-code-cat/contracts";

export type SwatchRole = "background" | "text" | "accent";

export interface Swatch {
    role: SwatchRole;
    hex: string;
}

const HEX = /^#[0-9a-f]{6}$/i;

export function isDrawableHex(value: string | null | undefined): value is string {
    return typeof value === "string" && HEX.test(value);
}

/** Background, text, then up to three accents; invalid or repeated colours left out. */
export function swatchesOf(summary: WebReferenceSummaryDto): Swatch[] {
    const palette = summary.palette;
    if (!palette) return [];
    const candidates: Swatch[] = [
        ...(palette.background ? [{ role: "background" as const, hex: palette.background }] : []),
        ...(palette.text ? [{ role: "text" as const, hex: palette.text }] : []),
        ...palette.accents.slice(0, 3).map((hex) => ({ role: "accent" as const, hex })),
    ];
    const seen = new Set<string>();
    return candidates.filter((swatch) => {
        const key = swatch.hex.toLowerCase();
        if (!isDrawableHex(key) || seen.has(key)) return false;
        seen.add(key);
        return true;
    }).map((swatch) => ({ ...swatch, hex: swatch.hex.toLowerCase() }));
}

/** Heading and body families; one entry when they are the same family. "custom" is an unnamed font. */
export function fontsOf(summary: WebReferenceSummaryDto): { heading: string | null; body: string | null; same: boolean } | null {
    const fonts = summary.fonts;
    if (!fonts || (!fonts.heading && !fonts.body)) return null;
    const same = Boolean(fonts.heading && fonts.body && fonts.heading.toLowerCase() === fonts.body.toLowerCase());
    return { heading: fonts.heading, body: same ? null : fonts.body, same };
}

/** i18n key of where the tokens come from. */
export function sourceKey(summary: WebReferenceSummaryDto): string | null {
    if (summary.tokenSource === "static") return "webReference.card.source.static";
    if (summary.tokenSource === "rendered") return "webReference.card.source.rendered";
    return null;
}

/** A few CSS variables, values shortened for one line. */
export function variablesOf(summary: WebReferenceSummaryDto, max = 3, maxValueChars = 28): Array<{ name: string; value: string }> {
    return summary.cssVariables.slice(0, max).map(({ name, value }) => ({
        name,
        value: value.length > maxValueChars ? `${value.slice(0, maxValueChars - 1)}…` : value,
    }));
}

/** Ready with tokens: the card shows what was extracted; otherwise it shows the reason. */
export function isReadable(summary: WebReferenceSummaryDto): boolean {
    return summary.status === "ready" && summary.tokenSource !== null;
}

/** i18n key of a failed "Rileggi" from its HTTP status. */
export function rereadErrorKey(status: number | undefined): string {
    return status === 429 ? "webReference.card.rereadLimit" : "webReference.card.rereadFailed";
}
