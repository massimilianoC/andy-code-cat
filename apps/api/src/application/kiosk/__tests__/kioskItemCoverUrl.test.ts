import { describe, expect, it } from "vitest";
import { kioskItemCoverUrl } from "../ReadPublicKiosk";

describe("kioskItemCoverUrl — a shelf card's picture", () => {
    it("prefers the owner's featured image", () => {
        expect(kioskItemCoverUrl({ coverAssetId: "a1", seo: { imageAssetId: "s1" } }, true, "https://x.example.com")).toBe("/p/media/a1");
    });

    it("then the social image override", () => {
        expect(kioskItemCoverUrl({ seo: { imageAssetId: "s1" } }, true, "https://x.example.com")).toBe("/p/media/s1");
    });

    it("then the live version's screenshot, published as the site's og-image.jpg", () => {
        expect(kioskItemCoverUrl({}, true, "https://x.example.com/")).toBe("https://x.example.com/og-image.jpg");
        expect(kioskItemCoverUrl({}, true, "/x/")).toBe("/x/og-image.jpg");
    });

    it("is null without any picture", () => {
        expect(kioskItemCoverUrl({}, false, "https://x.example.com")).toBeNull();
        expect(kioskItemCoverUrl({}, true, null)).toBeNull();
    });
});
