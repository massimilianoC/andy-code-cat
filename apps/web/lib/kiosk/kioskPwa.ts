/**
 * A kiosk as an installable web app (docs/specs/KIOSK_MODE.md §6 step B): its manifest and the
 * platform icon, built here so the routes stay thin and the rules are tested.
 *
 * No service worker: current Chromium browsers install a page with a manifest and icons without
 * one, and Safari's "Add to Home Screen" never needed one. Nothing of the kiosk (its shelf, scores,
 * runs) is cached by the app: a totem always shows the shelf as the API gives it.
 */
import { kioskManifestPath, kioskPath, SLUG_FORMAT_RE } from "@andy-code-cat/contracts";

/** Design system colours (tailwind.config.ts: `background`, `primary`). */
export const KIOSK_PWA_BACKGROUND = "#0f1117";
export const KIOSK_PWA_PRIMARY = "#6366f1";
export const KIOSK_ICON_SIZES = [192, 512] as const;
export type KioskIconSize = (typeof KIOSK_ICON_SIZES)[number];
const SHORT_NAME_MAX = 12;

/** A slug a kiosk can have (the published-site slug shape); anything else gets no manifest. */
export function isKioskSlugShape(slug: string): boolean {
    return SLUG_FORMAT_RE.test(slug);
}

export function kioskIconPath(slug: string, size: KioskIconSize | "svg"): string {
    return size === "svg" ? `${kioskPath(slug)}/icon/svg` : `${kioskPath(slug)}/icon/${size}`;
}

export function kioskIconSize(value: string): KioskIconSize | "svg" | null {
    if (value === "svg") return "svg";
    const size = Number(value);
    return (KIOSK_ICON_SIZES as readonly number[]).includes(size) ? (size as KioskIconSize) : null;
}

/** The home-screen label: the title when it is short, else its first words that fit. */
export function kioskShortName(title: string): string {
    const clean = title.trim().replace(/\s+/g, " ");
    if (clean.length <= SHORT_NAME_MAX) return clean;
    let out = "";
    for (const word of clean.split(" ")) {
        const next = out ? `${out} ${word}` : word;
        if (next.length > SHORT_NAME_MAX) break;
        out = next;
    }
    return out || clean.slice(0, SHORT_NAME_MAX);
}

export interface KioskWebManifest {
    id: string;
    name: string;
    short_name: string;
    description: string;
    start_url: string;
    scope: string;
    display: "fullscreen";
    display_override: string[];
    orientation: "any";
    background_color: string;
    theme_color: string;
    lang: string;
    icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
}

/** The kiosk's manifest: its name, the platform icon, full screen, opening on the kiosk. */
export function kioskWebManifest(input: { slug: string; title: string | null; lang: "it" | "en" }): KioskWebManifest {
    const path = kioskPath(input.slug);
    const name = (input.title?.trim() || input.slug).slice(0, 80);
    return {
        id: path,
        name,
        short_name: kioskShortName(name),
        description: input.lang === "en" ? `${name} — a kiosk by Andy` : `${name} — un kiosk di Andy`,
        start_url: path,
        scope: path,
        display: "fullscreen",
        display_override: ["fullscreen", "standalone"],
        orientation: "any",
        background_color: KIOSK_PWA_BACKGROUND,
        theme_color: KIOSK_PWA_BACKGROUND,
        lang: input.lang,
        icons: [
            { src: kioskIconPath(input.slug, "svg"), sizes: "any", type: "image/svg+xml", purpose: "any" },
            ...KIOSK_ICON_SIZES.map((size) => ({ src: kioskIconPath(input.slug, size), sizes: `${size}x${size}`, type: "image/png", purpose: "any" })),
            // The drawing keeps to the safe zone, so the largest one also serves as the maskable icon.
            { src: kioskIconPath(input.slug, 512), sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    };
}

/** Where the page links its manifest. */
export function kioskManifestHref(slug: string): string {
    return kioskManifestPath(slug);
}

/**
 * The platform's mark (the cat of the app bar's 🐱) as an app icon: a cat's head on the primary
 * colour, drawn inside the maskable safe zone (the central 80%), so launchers may crop it to any shape.
 */
export function kioskIconSvg(size = 512): string {
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">`,
        `<rect width="512" height="512" fill="${KIOSK_PWA_PRIMARY}"/>`,
        `<path d="M150 214 L164 112 L230 168 Z M362 214 L348 112 L282 168 Z" fill="#ffffff"/>`,
        `<ellipse cx="256" cy="268" rx="132" ry="114" fill="#ffffff"/>`,
        `<ellipse cx="208" cy="258" rx="16" ry="24" fill="${KIOSK_PWA_BACKGROUND}"/>`,
        `<ellipse cx="304" cy="258" rx="16" ry="24" fill="${KIOSK_PWA_BACKGROUND}"/>`,
        `<path d="M244 300 L268 300 L256 314 Z" fill="${KIOSK_PWA_PRIMARY}"/>`,
        `<path d="M256 314 Q240 334 222 326 M256 314 Q272 334 290 326" stroke="${KIOSK_PWA_BACKGROUND}" stroke-width="7" fill="none" stroke-linecap="round"/>`,
        `</svg>`,
    ].join("");
}
