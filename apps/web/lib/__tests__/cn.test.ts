import { describe, expect, it } from "vitest";
import { cn, TYPE_SCALE_TOKENS } from "../utils";
import config from "../../tailwind.config";

describe("cn", () => {
    it("keeps type-scale tokens next to a text colour", () => {
        for (const token of TYPE_SCALE_TOKENS) {
            expect(cn(`text-${token}`, "text-muted-foreground")).toBe(`text-${token} text-muted-foreground`);
            expect(cn("text-primary", `text-${token}`)).toBe(`text-primary text-${token}`);
        }
    });

    it("lets a later type-scale token override an earlier font size", () => {
        expect(cn("text-caption", "text-body")).toBe("text-body");
        expect(cn("text-sm", "text-label")).toBe("text-label");
        expect(cn("text-title", "text-lg")).toBe("text-lg");
    });

    it("still merges conflicting colours", () => {
        expect(cn("text-body text-red-500", "text-foreground")).toBe("text-body text-foreground");
    });

    it("covers every fontSize token in tailwind.config", () => {
        const sizes = Object.keys((config.theme?.extend as { fontSize?: Record<string, unknown> })?.fontSize ?? {});
        expect([...sizes].sort()).toEqual([...TYPE_SCALE_TOKENS].sort());
    });
});
