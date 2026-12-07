import { stripAndyRuntime } from "./andyRuntime";
import { decompilePlatformForms } from "./serviceManifest";
import { stripSiteLegalLinks } from "./siteLegal";

/**
 * The SOURCE of a delivered page: everything a platform delivery writes into a page, taken out.
 * One function for every inverse, so an input path cannot apply some and forget others.
 *
 * | Delivery product                            | Inverse                  |
 * |---------------------------------------------|--------------------------|
 * | runtime tag, site page anchors              | stripAndyRuntime         |
 * | forms compiled from the manifest (+ mount)  | decompilePlatformForms   |
 * | legal links (address, preview inert marks)  | stripSiteLegalLinks      |
 *
 * A new SDK module that writes into the page adds its inverse HERE, and its product to the
 * round-trip fixture (platformDelivery.contract.test.ts): `stripPlatformDelivery(render(s)) === s`
 * for every delivery mode is what the conformance gate checks on every version.
 */
export function stripPlatformDelivery(html: string): { html: string; removed: { runtime: boolean; forms: string[]; legal: boolean } } {
    if (!html) return { html, removed: { runtime: false, forms: [], legal: false } };
    const withoutRuntime = stripAndyRuntime(html);
    const { html: withoutForms, restored } = decompilePlatformForms(withoutRuntime);
    const withoutLegal = stripSiteLegalLinks(withoutForms);
    return {
        html: withoutLegal,
        removed: { runtime: withoutRuntime !== html, forms: restored, legal: withoutLegal !== withoutForms },
    };
}
