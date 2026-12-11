/**
 * The Brief tab reads the style-tag catalog by the keys `GET /v1/style-tags` returns ("TC-VISUAL"):
 * read by the plain key ("visual") every category was empty and the tags were never offered.
 */
import { describe, expect, it } from "vitest";
import { ACCOUNT_TAG_CATEGORIES, PROJECT_TAG_CATEGORIES, catalogTags, hubCatalogTags } from "../HubBriefTab";

const tag = (id: string) => ({ id, label: id, category: "x" }) as never;

describe("catalogTags", () => {
    it("reads a category by its TC- key, and by a plain key for a catalog keyed so", () => {
        expect(catalogTags({ "TC-VISUAL": [tag("VS-01")] }, "visual")).toHaveLength(1);
        expect(catalogTags({ visual: [tag("VS-01")] }, "visual")).toHaveLength(1);
        expect(catalogTags({}, "visual")).toEqual([]);
    });

    it("offers the account's card its tags, and leaves a project's Hub as it was (owner decision pending)", () => {
        const catalog = { "TC-VISUAL": [tag("VS-01")] };
        expect(hubCatalogTags(catalog, "visual", true)).toHaveLength(1);
        expect(hubCatalogTags(catalog, "visual", false)).toEqual([]);
    });

    it("gives the account's card the questionnaire's ten categories, identity included", () => {
        expect(ACCOUNT_TAG_CATEGORIES.map((c) => c.field)).toEqual([
            "identityTags", "sectorTags", "audienceTags", "visualTags", "paletteTags",
            "typographyTags", "layoutTags", "toneTags", "referenceTags", "featureTags",
        ]);
        expect(PROJECT_TAG_CATEGORIES.map((c) => c.key)).toContain("era");
    });
});
