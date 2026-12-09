import { describe, expect, it } from "vitest";
import {
    ARCADE_FIT_MODE_KEY, isRotatableScreen, nextArcadeFitMode, orientationMismatch, readArcadeFitMode, saveArcadeFitMode, shouldShowRotateHint,
} from "../viewport";

function memoryStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
        data,
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
    };
}

describe("rotate hint", () => {
    it("asks to rotate only when the declared orientation differs from the device's", () => {
        expect(orientationMismatch("landscape", "portrait")).toBe(true);
        expect(orientationMismatch("portrait", "landscape")).toBe(true);
        expect(orientationMismatch("landscape", "landscape")).toBe(false);
        expect(orientationMismatch("portrait", "portrait")).toBe(false);
    });

    it("never asks for a game that declared any orientation, or nothing yet", () => {
        for (const current of ["portrait", "landscape"] as const) {
            expect(orientationMismatch("any", current)).toBe(false);
            expect(orientationMismatch(null, current)).toBe(false);
            expect(orientationMismatch(undefined, current)).toBe(false);
        }
    });

    it("counts only phones and tablets: a finger as main pointer, a hand-held short side", () => {
        expect(isRotatableScreen({ coarsePointer: true, width: 390, height: 844 })).toBe(true);
        expect(isRotatableScreen({ coarsePointer: true, width: 1366, height: 1024 })).toBe(true);
        expect(isRotatableScreen({ coarsePointer: false, width: 390, height: 844 })).toBe(false); // a narrow desktop window
        expect(isRotatableScreen({ coarsePointer: true, width: 1920, height: 1080 })).toBe(false); // a totem screen
    });

    it("shows the hint on a mismatch, unless dismissed, covered or on a fixed screen", () => {
        const base = { declared: "landscape" as const, current: "portrait" as const, rotatable: true, dismissed: false, covered: false };
        expect(shouldShowRotateHint(base)).toBe(true);
        expect(shouldShowRotateHint({ ...base, current: "landscape" })).toBe(false);
        expect(shouldShowRotateHint({ ...base, declared: "any" })).toBe(false);
        expect(shouldShowRotateHint({ ...base, dismissed: true })).toBe(false);
        expect(shouldShowRotateHint({ ...base, covered: true })).toBe(false);
        expect(shouldShowRotateHint({ ...base, rotatable: false })).toBe(false);
        expect(shouldShowRotateHint({ ...base, declared: "portrait", current: "landscape" })).toBe(true);
    });
});

describe("fit mode", () => {
    it("defaults to fit and reads back what was saved on this device", () => {
        const storage = memoryStorage();
        expect(readArcadeFitMode(storage)).toBe("fit");
        saveArcadeFitMode("expand", storage);
        expect(storage.data.get(ARCADE_FIT_MODE_KEY)).toBe("expand");
        expect(readArcadeFitMode(storage)).toBe("expand");
        saveArcadeFitMode("fit", storage);
        expect(readArcadeFitMode(storage)).toBe("fit");
    });

    it("falls back to fit on an unknown value, no storage or a blocked one", () => {
        expect(readArcadeFitMode(memoryStorage({ [ARCADE_FIT_MODE_KEY]: "zoom" }))).toBe("fit");
        expect(readArcadeFitMode(null)).toBe("fit");
        expect(readArcadeFitMode({ getItem: () => { throw new Error("blocked"); } })).toBe("fit");
        expect(() => saveArcadeFitMode("expand", { setItem: () => { throw new Error("quota"); } })).not.toThrow();
        expect(() => saveArcadeFitMode("expand", null)).not.toThrow();
    });

    it("toggles between the two modes", () => {
        expect(nextArcadeFitMode("fit")).toBe("expand");
        expect(nextArcadeFitMode("expand")).toBe("fit");
    });
});
