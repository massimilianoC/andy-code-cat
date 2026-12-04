import { describe, expect, it } from "vitest";
import { extractMediaPlaceholderKeys } from "../replaceMediaPlaceholders";
import { fillMissingMedia, MISSING_MEDIA_PLACEHOLDER_URL } from "../missingMediaPlaceholder";

describe("missing media placeholder", () => {
    const artifacts = {
        html: '<section><img src="asset://media/gelato-pistacchio" alt="Gelato al pistacchio"></section>',
        css: ".hero{background-image:url(asset://media/laboratorio-gelato)}",
        js: "",
    };

    it("leaves no asset://media placeholder, so the version can be activated", () => {
        const { artifacts: filled, filledKeys } = fillMissingMedia(artifacts);
        expect(extractMediaPlaceholderKeys(filled)).toEqual([]);
        expect(filledKeys.sort()).toEqual(["gelato-pistacchio", "laboratorio-gelato"]);
    });

    it("keeps the element's media key for Modifica and the alt text", () => {
        const { artifacts: filled } = fillMissingMedia(artifacts);
        expect(filled.html).toContain('data-media-key="gelato-pistacchio"');
        expect(filled.html).toContain('alt="Gelato al pistacchio"');
    });

    it("is valid in an unquoted CSS url()", () => {
        expect(MISSING_MEDIA_PLACEHOLDER_URL).not.toMatch(/[\s()'"]/);
        const { artifacts: filled } = fillMissingMedia(artifacts);
        expect(filled.css).toContain(`url(${MISSING_MEDIA_PLACEHOLDER_URL})`);
    });

    it("changes nothing when every image was found", () => {
        const done = { html: '<img src="/a.jpg">', css: "", js: "" };
        expect(fillMissingMedia(done)).toEqual({ artifacts: done, filledKeys: [] });
    });
});
