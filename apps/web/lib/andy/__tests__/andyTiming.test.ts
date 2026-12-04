import { describe, expect, it } from "vitest";
import { MIN_TYPING_PAGES, TYPING_FRAME_MS, TYPING_PAGE_FRAMES, typingHoldMs } from "../andyTiming";

const full = MIN_TYPING_PAGES * TYPING_PAGE_FRAMES * TYPING_FRAME_MS;

describe("Andy timing", () => {
    it("keeps typing until four pages are done after a quick run", () => {
        expect(typingHoldMs(0, 1000)).toBe(full - 1000);
    });
    it("goes idle at once after a long run", () => {
        expect(typingHoldMs(0, full + 5000)).toBe(0);
    });
    it("four pages last about thirteen seconds", () => {
        expect(full).toBe(13_200);
    });
});
