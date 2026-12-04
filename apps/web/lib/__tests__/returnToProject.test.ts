import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rememberOpenProject, revealProjectCard, takeReturnProject } from "../returnToProject";

describe("back to the project you came from", () => {
    beforeEach(() => {
        const store = new Map<string, string>();
        vi.stubGlobal("sessionStorage", {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => { store.set(k, v); },
            removeItem: (k: string) => { store.delete(k); },
        });
        vi.stubGlobal("window", globalThis);
        vi.useFakeTimers();
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

    it("remembers the open project once", () => {
        rememberOpenProject("p1");
        expect(takeReturnProject()).toBe("p1");
        expect(takeReturnProject()).toBeNull();
    });

    it("scrolls to the card and outlines it briefly; false when the card is not on screen", () => {
        const card = { dataset: { projectId: "b" } as Record<string, string | undefined>, scrollIntoView: vi.fn() };
        const other = { dataset: { projectId: "a" }, scrollIntoView: vi.fn() };
        const root = { querySelectorAll: () => [other, card] } as unknown as ParentNode;
        expect(revealProjectCard("b", root)).toBe(true);
        expect(card.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
        expect(card.dataset.returned).toBe("true");
        vi.advanceTimersByTime(3000);
        expect(card.dataset.returned).toBeUndefined();
        expect(revealProjectCard("missing", root)).toBe(false);
    });
});
