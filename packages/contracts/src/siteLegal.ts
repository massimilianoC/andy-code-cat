/**
 * The site's own policy (owner, 2026-12-01): ONE page per published site, served by the platform
 * on the site's origin (`/p/{publishId}/_pf/legal`), with a section for privacy, cookies, anonymous
 * statistics and AI-generated content. It names nobody: the controller is "the operator of this
 * site", unless the owner set a policy of their own in the form settings.
 *
 * The SDK side is a marker, not a module: `<a data-andy-legal="privacy">` (or cookie, ai, stats,
 * all). Each delivery rewrites the tag deterministically: a published site gets the address of its
 * policy, the ZIP export a bundled `legal.html`, a preview an inert anchor. No JavaScript needed,
 * no footer imposed: the model places the links where the design wants them.
 */

export const SITE_LEGAL_SECTIONS = ["all", "privacy", "cookie", "stats", "ai"] as const;
export type SiteLegalSection = (typeof SITE_LEGAL_SECTIONS)[number];

/** The policy of a published site, on its own origin. */
export function sitePolicyPath(publishId: string): string {
    return `/p/${publishId}/_pf/legal`;
}

/** The ZIP export carries the same page as a file next to index.html. */
export const SITE_POLICY_EXPORT_FILE = "legal.html";

const LEGAL_TAG = /<a\b([^>]*?\bdata-andy-legal\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))[^>]*)>/gi;
const STRIPPED = /\s(?:href|target|rel)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+)/gi;
/** What the preview adds to make the link inert: delivery, never source (and never on a published site). */
const PREVIEW_TITLE = "Informativa disponibile sul sito pubblicato";
const PREVIEW_ONLY = new RegExp(String.raw`\s(?:title\s*=\s*"${PREVIEW_TITLE}"|aria-disabled\s*=\s*"true")`, "gi");

function sourceAttributes(attributes: string): string {
    return attributes.replace(STRIPPED, "").replace(PREVIEW_ONLY, "");
}

function sectionOf(raw: string): SiteLegalSection {
    const value = raw.trim().toLowerCase();
    return (SITE_LEGAL_SECTIONS as readonly string[]).includes(value) ? value as SiteLegalSection : "all";
}

/**
 * Points every `data-andy-legal` link at the policy. `base` null (preview): the link stays inert,
 * the policy exists only once the site is published. Idempotent: href/target/rel are rewritten.
 */
export function applySiteLegalLinks(html: string, base: string | null): string {
    if (!/data-andy-legal/i.test(html)) return html;
    return html.replace(LEGAL_TAG, (_tag, attributes: string, dq?: string, sq?: string, bare?: string) => {
        const section = sectionOf(dq ?? sq ?? bare ?? "");
        const rest = sourceAttributes(attributes);
        const anchor = section === "all" ? "" : `#${section}`;
        return base
            ? `<a${rest} href="${base}${anchor}" target="_blank" rel="noopener">`
            : `<a${rest} href="#" title="${PREVIEW_TITLE}" aria-disabled="true">`;
    });
}

/**
 * The inverse of applySiteLegalLinks: every `data-andy-legal` link back to its source form, with no
 * address and nothing the preview added. Before 2026.12.07.5 the preview's `title` and
 * `aria-disabled` survived a save, piled up on each one, and reached the published site, where a
 * working link was announced as disabled.
 */
export function stripSiteLegalLinks(html: string): string {
    if (!/data-andy-legal/i.test(html)) return html;
    return html.replace(LEGAL_TAG, (_tag, attributes: string) => `<a${sourceAttributes(attributes)}>`);
}

/** Appended to the preset layer of every generation (systemPromptLayers.buildPresetLayerFromPreset). */
export const ANDY_LEGAL_PROMPT_BLOCK = [
    "## LEGAL LINKS (platform contract)",
    "LEGAL: the platform writes and hosts this site's privacy, cookie, statistics and AI policy. Where the design has a footer (a game: its menu or credits screen), link it with <a data-andy-legal='privacy'>Privacy</a>, <a data-andy-legal='cookie'>Cookie</a> and <a data-andy-legal='ai'>Contenuti AI</a> (labels in the site's language), no href: the platform fills the address. Write no policy page or text, no cookie banner and no consent popup; never name the site owner as data controller.",
].join("\n");
