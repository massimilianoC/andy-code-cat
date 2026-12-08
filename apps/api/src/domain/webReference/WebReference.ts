/**
 * Web reference: what the module reads from a public web page and what it returns
 * (docs/specs/WEB_REFERENCE_MODULE.md, STYLE_FROM_URL.md). Types and ports only.
 *
 * Every URL is treated the same: it is inspiration from a public web page (STYLE_FROM_URL.md §8).
 */

/** Limits of one reading. Fixed in code; not configurable per request. */
export const WEB_REFERENCE_LIMITS = Object.freeze({
    maxUrlsPerCall: 4,
    maxRedirects: 5,
    /** Static fetch: response body. */
    maxBodyBytes: 10 * 1024 * 1024,
    maxHeaderBytes: 64 * 1024,
    /** Static fetch and browser navigation timeout, clamped to [min, max]. */
    navigationTimeoutMs: 15_000,
    minNavigationTimeoutMs: 2_000,
    maxNavigationTimeoutMs: 60_000,
    /** Whole capture of one URL in the browser. */
    captureTimeoutMs: 30_000,
    /** Bytes the browser may download for one URL (all sub-resources). */
    maxTransferBytes: 25 * 1024 * 1024,
    /** Minimum gap between two top-level requests to the same host. */
    perHostIntervalMs: 1_000,
    desktopViewport: { width: 1440, height: 900 },
    mobileViewport: { width: 390, height: 844 },
    maxFullPageHeight: 4_000,
    textSampleChars: 1_500,
    maxImages: 24,
    /** Budget of the context block per URL. */
    contextBudgetChars: 1_500,
    /** Static style reading: linked stylesheets (`<link rel=stylesheet>` and one level of `@import`). */
    maxStylesheets: 8,
    maxStylesheetBytes: 2 * 1024 * 1024,
    maxStylesheetTotalBytes: 4 * 1024 * 1024,
    /** All stylesheet requests of one page, together. */
    stylesheetsTimeoutMs: 20_000,
    /** `<style>` blocks and `style=""` attributes read from the HTML. */
    maxInlineStyleBytes: 512 * 1024,
    maxStyleAttributes: 500,
});

export const STYLE_READER_USER_AGENT = "AndyCodeCat-StyleReader/1.0 (+https://github.com/massimilianoC/andy-code-cat)";

export function clampNavigationTimeout(ms: number): number {
    const { minNavigationTimeoutMs: min, maxNavigationTimeoutMs: max } = WEB_REFERENCE_LIMITS;
    return Math.min(max, Math.max(min, Number.isFinite(ms) ? ms : WEB_REFERENCE_LIMITS.navigationTimeoutMs));
}

// ---------------------------------------------------------------------------------------------
// Static fetch (pinned IP, manual redirects)
// ---------------------------------------------------------------------------------------------

export interface StaticPageResponse {
    requestedUrl: string;
    /** After redirects; every hop was validated by the guard. */
    finalUrl: string;
    redirects: string[];
    status: number;
    contentType: string;
    headers: Record<string, string>;
    /**
     * Decoded body: the HTML of a page, the CSS of a stylesheet (`as: "stylesheet"`); for an error
     * status, the beginning of the body (pages) or nothing (stylesheets).
     */
    html: string;
    bytes: number;
}

export interface StaticFetchOptions {
    signal?: AbortSignal;
    /**
     * What is expected: a web page (default; text/html or xhtml) or a stylesheet (text/css only).
     * Both go through the same guard, pinning and redirect re-check.
     */
    as?: "page" | "stylesheet";
    /** Body cap for a stylesheet (≤ maxStylesheetBytes). */
    maxBytes?: number;
}

export type WebFetchErrorCode =
    | "refused" // the guard refused the URL or a redirect hop
    | "dns_failed"
    | "timeout"
    | "too_large"
    | "too_many_redirects"
    | "content_type"
    | "network"
    | "aborted";

export class WebFetchError extends Error {
    constructor(readonly code: WebFetchErrorCode, message: string) {
        super(message);
        this.name = "WebFetchError";
    }
}

export interface StaticPageFetcher {
    /** Throws WebFetchError. A non-2xx HTML status is returned, not thrown (the caller classifies it). */
    fetch(url: string, options?: StaticFetchOptions): Promise<StaticPageResponse>;
}

// ---------------------------------------------------------------------------------------------
// Capture (headless browser)
// ---------------------------------------------------------------------------------------------

export type ColorRole = "background" | "text" | "link" | "accent" | "gradient";

/** One measured colour: a CSS colour already converted to sRGB hex in the page, and its weight. */
export interface ColorSample {
    hex: string;
    role: ColorRole;
    /** Painted area in px² (backgrounds), ink estimate (text), count × area (accents). */
    weight: number;
}

export interface FontSample {
    family: string;
    sizePx: number;
    weight: number;
    /** Ratio to the font size; null when "normal". */
    lineHeight: number | null;
    letterSpacingPx: number;
    textTransform: string;
    italic: boolean;
}

export const SECTION_ROLES = [
    "header", "nav", "hero", "features", "about", "team", "testimonials", "pricing", "faq",
    "gallery", "logos", "stats", "blog", "contact", "newsletter", "cta", "content", "footer",
] as const;
export type SectionRole = (typeof SECTION_ROLES)[number];

export interface OutlineSection {
    role: SectionRole;
    tag: string;
    /** Heading text, ≤ 80 chars. Data for analysis; never reproduced in a generation. */
    heading: string | null;
    heightPx: number;
    /** Items in the first row of the section's main grid, when ≥ 2. */
    columns: number | null;
    /** Where the largest image sits. */
    media: "left" | "right" | "full" | "background" | null;
    /** Tone of the section background. */
    tone: "light" | "dark" | "colour" | "image";
    backgroundHex: string | null;
}

export interface PageMeta {
    title: string;
    description: string;
    lang: string;
    og: Record<string, string>;
    themeColor: string | null;
    canonical: string | null;
    generator: string | null;
}

export interface LogoCandidate {
    kind: "img" | "svg" | "favicon" | "og:image";
    src: string | null;
    alt: string | null;
    width: number;
    height: number;
}

export interface PageImage {
    src: string;
    alt: string;
    width: number;
    height: number;
    kind: "img" | "background";
}

/** What the in-page script measures. Raw: tokens are derived from it deterministically. */
export interface PageExtraction {
    meta: PageMeta;
    colors: ColorSample[];
    cssVariables: Array<{ name: string; value: string }>;
    typography: { h1: FontSample | null; h2: FontSample | null; h3: FontSample | null; body: FontSample | null; button: FontSample | null };
    loadedFonts: string[];
    /** Rounded px value → occurrences. */
    radii: Array<{ px: number; count: number }>;
    buttonRadii: Array<{ px: number; count: number }>;
    shadows: Array<{ value: string; count: number }>;
    /** Vertical padding of the outline sections, px. */
    sectionPaddings: number[];
    /** Flex/grid gaps, px → occurrences. */
    gaps: Array<{ px: number; count: number }>;
    logoCandidates: LogoCandidate[];
    outline: OutlineSection[];
    landmarks: string[];
    textSample: string;
    images: PageImage[];
    documentHeight: number;
    /** For bot-wall detection of the rendered page. */
    visibleTextLength: number;
    htmlHead: string;
}

export interface PageScreenshots {
    /** JPEG, 1440×900 first view. */
    desktop: Buffer;
    /** JPEG, 1440 wide, full page capped at maxFullPageHeight. */
    desktopFullPage: Buffer;
    /** JPEG, 390×844 first view (device scale 2). */
    mobile: Buffer;
}

export interface CaptureTrace {
    durationMs: number;
    transferBytes: number;
    /** The browser hit maxTransferBytes: further downloads were cut, measured what had loaded. */
    transferCapReached: boolean;
    blockedRequests: number;
    /** Hosts the guard refused for sub-requests, with the reason (≤ 10). */
    refusedHosts: Array<{ host: string; reason: string }>;
}

export interface PageCapture {
    finalUrl: string;
    status: number;
    headers: Record<string, string>;
    /**
     * What the in-page script returned. Untrusted: it ran in the page's own JavaScript world, which the
     * page controls. The use case validates and clamps it (sanitizePageExtraction) before any use.
     */
    extraction: unknown;
    screenshots: PageScreenshots;
    trace: CaptureTrace;
}

/**
 * `unavailable`: this process cannot render pages at all (running as root, where Chrome would need
 * `--no-sandbox`, or no browser binary). The page itself may be fine: the result is `unreadable`, and
 * the person is asked for a screenshot. `browser`: the browser failed on this page.
 */
export type WebCaptureErrorCode = "refused" | "timeout" | "navigation" | "browser" | "unavailable" | "aborted";

export class WebCaptureError extends Error {
    constructor(readonly code: WebCaptureErrorCode, message: string) {
        super(message);
        this.name = "WebCaptureError";
    }
}

export interface PageCapturer {
    /** Throws WebCaptureError. `url` has already passed the guard; sub-requests are guarded again inside. */
    capture(url: string, options?: { signal?: AbortSignal }): Promise<PageCapture>;
}

// ---------------------------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------------------------

export interface PaletteColor {
    hex: string;
    /** Share of the measured weight of its role group, 0–1. */
    share: number;
    roles: ColorRole[];
    neutral: boolean;
}

export interface StyleTokens {
    /**
     * `rendered`: measured in a browser (computed styles, painted area). `static`: read from the HTML
     * and the CSS the site declares, without running it (approximate). Readings stored before this
     * field existed are rendered ones.
     */
    source?: "static" | "rendered";
    theme: "light" | "dark";
    palette: {
        background: string | null;
        surface: string | null;
        text: string | null;
        accents: string[];
        /** Every merged colour, ranked by weight (≤ 10). */
        ranked: PaletteColor[];
    };
    typography: {
        heading: { family: string; generic: string; weight: number } | null;
        body: { family: string; generic: string; sizePx: number; lineHeight: number | null } | null;
        button: { family: string; sizePx: number; weight: number; textTransform: string } | null;
        /** px of h1, h2, h3, body, when measured. */
        scale: { h1: number | null; h2: number | null; h3: number | null; body: number | null };
        pairing: string;
        webFonts: string[];
    };
    shape: {
        radiusPx: number[];
        buttonRadiusPx: number | null;
        corners: "sharp" | "soft" | "rounded" | "pill" | "mixed";
        shadows: string[];
        elevation: "flat" | "subtle" | "pronounced";
    };
    spacing: {
        sectionPaddingPx: number | null;
        gapsPx: number[];
        density: "compact" | "balanced" | "airy" | "unknown";
    };
    /** `:root` custom properties that look like design tokens (≤ 16). */
    cssVariables: Array<{ name: string; value: string }>;
}

export interface ToneNotes {
    lang: string;
    averageSentenceWords: number | null;
    address: "direct (you)" | "collective (we)" | "both" | "impersonal";
    exclamations: "none" | "few" | "many";
    emoji: boolean;
    uppercaseHeadings: boolean;
}

export type WebReferenceStatus = "ready" | "unreadable" | "refused" | "failed";

export interface WebReferenceResult {
    /** As given by the caller. */
    url: string;
    /** After normalisation and redirects (null when refused before any request). */
    finalUrl: string | null;
    host: string | null;
    status: WebReferenceStatus;
    /** Why the status is not "ready" (null when ready). */
    reason: string | null;
    meta: PageMeta | null;
    tokens: StyleTokens | null;
    outline: OutlineSection[];
    landmarks: string[];
    tone: ToneNotes | null;
    textSample: string;
    images: PageImage[];
    logoCandidates: LogoCandidate[];
    screenshots: PageScreenshots | null;
    trace: {
        startedAt: string;
        durationMs: number;
        staticFetch: { status: number; finalUrl: string; contentType: string; bytes: number; redirects: string[] } | null;
        /** The static style reading (HTML + linked CSS), when the page was fetched. */
        staticStyles?: StaticStylesTrace | null;
        capture: CaptureTrace | null;
        /** Why the browser capture did not run or failed, when the static reading was used instead. */
        captureError?: string | null;
    };
}

// ---------------------------------------------------------------------------------------------
// Static style reading (no browser): the HTML and the CSS it links, never executed
// ---------------------------------------------------------------------------------------------

/** Frameworks recognised from `<script src>` names and HTML markers only (no script is downloaded). */
export const FRAMEWORK_HINTS = ["next", "nuxt", "react", "vue", "angular", "svelte", "astro", "gatsby", "tailwind", "wordpress", "shopify", "wix", "squarespace"] as const;
export type FrameworkHint = (typeof FRAMEWORK_HINTS)[number];

export interface StaticStylesTrace {
    /** Stylesheets read, in order (URL and bytes). */
    stylesheets: Array<{ url: string; bytes: number }>;
    /** Stylesheets not read, with the reason (refused by the guard, too large, not CSS, over the cap…; ≤ 12). */
    skipped: Array<{ url: string; reason: string }>;
    inlineStyleBytes: number;
    styleAttributes: number;
    frameworkHints: FrameworkHint[];
    /** The HTML is an empty shell filled by JavaScript (little visible text, an app root, scripts). */
    javascriptShell: boolean;
    /** The static reading gave usable tokens. */
    usable: boolean;
}
