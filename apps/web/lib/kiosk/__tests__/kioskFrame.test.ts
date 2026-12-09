import { describe, expect, it } from "vitest";
import {
    acceptsFrameMessage, expectedMessageOrigin, kioskFrameSandbox, kioskThemeVars, moveShelfFocus, postTarget,
} from "../kioskFrame";
import { resolveKioskItemUrl, resolveKioskMediaUrl } from "../../api/kiosks";

const APP = "https://app.example.test";
const SITE = "https://sites.example.test/p/aa11bb22/";

describe("kiosk frame", () => {
    it("keeps the published origin only when it is not the app's", () => {
        expect(kioskFrameSandbox(SITE, APP)).toBe("allow-scripts allow-forms allow-pointer-lock allow-same-origin");
        expect(kioskFrameSandbox(`${APP}/p/aa11bb22/`, APP)).toBe("allow-scripts allow-forms allow-pointer-lock");
        expect(kioskFrameSandbox("javascript:alert(1)", APP)).toBe("allow-scripts allow-forms allow-pointer-lock");
    });

    it("accepts messages only from the frame window at the expected origin", () => {
        const frame = {};
        const expected = expectedMessageOrigin(SITE, APP);
        expect(expected).toBe("https://sites.example.test");
        expect(acceptsFrameMessage({ source: frame, origin: "https://sites.example.test" }, frame, expected)).toBe(true);
        expect(acceptsFrameMessage({ source: frame, origin: "https://evil.example" }, frame, expected)).toBe(false);
        expect(acceptsFrameMessage({ source: {}, origin: "https://sites.example.test" }, frame, expected)).toBe(false);
        expect(acceptsFrameMessage({ source: null, origin: "https://sites.example.test" }, null, expected)).toBe(false);
        // Same-origin installs: the frame is opaque, its messages carry "null".
        expect(expectedMessageOrigin(`${APP}/p/x/`, APP)).toBe("null");
    });

    it("posts to the published origin, never * to a page with an origin", () => {
        expect(postTarget(SITE, APP)).toBe("https://sites.example.test");
        expect(postTarget(`${APP}/p/x/`, APP)).toBe("*");
        expect(postTarget("not a url", APP)).toBeNull();
    });

    it("resolves origin-relative addresses against the API origin", () => {
        expect(resolveKioskItemUrl("/p/aa11bb22/", "https://api.example.test")).toBe("https://api.example.test/p/aa11bb22/");
        expect(resolveKioskItemUrl("https://neon.example.test/", "https://api.example.test")).toBe("https://neon.example.test/");
        expect(resolveKioskMediaUrl(null, "https://api.example.test")).toBeNull();
        expect(resolveKioskMediaUrl("/p/media/a1", "https://api.example.test")).toBe("https://api.example.test/p/media/a1");
        // Same-origin API on the server (base ""): left origin-relative, never a thrown URL error.
        expect(resolveKioskItemUrl("/p/aa11bb22/", "")).toBe("/p/aa11bb22/");
        expect(resolveKioskMediaUrl("/p/media/a1", "")).toBe("/p/media/a1");
    });

    it("themes with valid colours only", () => {
        expect(kioskThemeVars(["#ff00aa", "#123"])).toEqual({ "--kiosk-accent": "#ff00aa", "--kiosk-accent-2": "#123" });
        expect(kioskThemeVars(["red;}body{", "#12"])).toEqual({});
    });

    it("moves the shelf focus on a grid, clamped", () => {
        expect(moveShelfFocus(0, "left", 5, 3)).toBe(0);
        expect(moveShelfFocus(0, "down", 5, 3)).toBe(3);
        expect(moveShelfFocus(3, "down", 5, 3)).toBe(4);
        expect(moveShelfFocus(4, "up", 5, 3)).toBe(1);
        expect(moveShelfFocus(0, "right", 0, 3)).toBe(0);
    });
});
