import { stripAndyRuntime } from "./andyRuntime";
import { decompilePlatformForms } from "./serviceManifest";
import { stripSiteLegalLinks } from "./siteLegal";
import { stripSiteSeo } from "./siteSeo";

/**
 * The SOURCE of a delivered page: everything a platform delivery writes into a page, taken out.
 * One function for every inverse, so an input path cannot apply some and forget others.
 *
 * | Delivery product                            | Inverse                  |
 * |---------------------------------------------|--------------------------|
 * | runtime tag, site page anchors              | stripAndyRuntime         |
 * | forms compiled from the manifest (+ mount)  | decompilePlatformForms   |
 * | legal links (address, preview inert marks)  | stripSiteLegalLinks      |
 * | SEO head of a published page (data-andy-seo) | stripSiteSeo             |
 *
 * A new SDK module that writes into the page adds its inverse HERE, and its product to the
 * round-trip fixture (platformDelivery.contract.test.ts): `stripPlatformDelivery(render(s)) === s`
 * for every delivery mode is what the conformance gate checks on every version.
 */
export function stripPlatformDelivery(html: string): { html: string; removed: { runtime: boolean; forms: string[]; legal: boolean; seo: boolean } } {
    if (!html) return { html, removed: { runtime: false, forms: [], legal: false, seo: false } };
    // The SEO head is written last at publish (after every service), so it is taken out first.
    const withoutSeo = stripSiteSeo(html);
    const withoutRuntime = stripAndyRuntime(withoutSeo);
    const { html: withoutForms, restored } = decompilePlatformForms(withoutRuntime);
    const withoutLegal = stripSiteLegalLinks(withoutForms);
    return {
        html: withoutLegal,
        removed: { runtime: withoutRuntime !== withoutSeo, forms: restored, legal: withoutLegal !== withoutForms, seo: withoutSeo !== html },
    };
}
