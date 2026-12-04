import { describe, expect, it } from "vitest";
import { mediaItemName } from "../dockImages";

describe("mediaItemName", () => {
    it("prefers the alt text", () => {
        expect(mediaItemName({ alt: "  Torta  ", src: "https://x.test/a.jpg" })).toBe("Torta");
    });
    it("falls back to the decoded file name without query or hash", () => {
        expect(mediaItemName({ alt: "", src: "https://x.test/img/torta%20mele.webp?w=300#x" })).toBe("torta mele.webp");
        expect(mediaItemName({ src: "/v1/projects/p/assets/abc/file.png" })).toBe("file.png");
    });
    it("returns null for embedded images and empty sources", () => {
        expect(mediaItemName({ alt: "", src: "data:image/png;base64,AAA" })).toBeNull();
        expect(mediaItemName({ src: "blob:http://x/1" })).toBeNull();
        expect(mediaItemName({ src: "" })).toBeNull();
    });
    it("keeps a malformed escape as is", () => {
        expect(mediaItemName({ src: "https://x.test/%E0%A4%A.png" })).toBe("%E0%A4%A.png");
    });
});
