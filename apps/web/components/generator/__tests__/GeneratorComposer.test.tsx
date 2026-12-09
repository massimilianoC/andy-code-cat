/**
 * The composer on the dark theme (owner report 2026-12-09: the brief Andy wrote was hard to read in
 * the kiosk's "new site" dialog). Tailwind's preflight is off, so a form control keeps the browser's
 * colours unless it names a token: every text the composer renders must name one.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { ARCADE_GENERATOR } from "@andy-code-cat/contracts";
import { COMPOSER_CLASSES, GeneratorComposer } from "../GeneratorComposer";

const TEXT_TOKEN = /\btext-(foreground|primary-foreground|muted-strong|muted-foreground|accent|destructive)\b/;

function render(): string {
    return renderToString(createElement(GeneratorComposer, { config: ARCADE_GENERATOR, lang: "it", onSubmit: async () => true, onCancel: () => undefined }));
}

function classesOf(html: string, tag: string): string[] {
    return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*class="([^"]*)"`, "g"))].map((match) => match[1]!);
}

describe("GeneratorComposer contrast (UI_DESIGN_SYSTEM.md §4.1)", () => {
    it("gives the brief field the text, placeholder and border tokens, also when Andy wrote it or is writing", () => {
        expect(COMPOSER_CLASSES.brief).toMatch(/\btext-foreground\b/);
        expect(COMPOSER_CLASSES.brief).toMatch(/\bplaceholder:text-muted-foreground\b/);
        expect(COMPOSER_CLASSES.brief).toMatch(/\bborder-solid\b/);
        expect(COMPOSER_CLASSES.brief).toMatch(/\bfont-sans\b/);
        // Andy's text keeps the foreground on a 10 % tint; writing dims to muted-strong, never opacity.
        expect(COMPOSER_CLASSES.briefFromAndy).not.toMatch(/\btext-/);
        expect(COMPOSER_CLASSES.briefWriting).toBe("text-muted-strong");
        const [textarea] = classesOf(render(), "textarea");
        expect(textarea).toContain("text-foreground");
    });

    it("names a text colour on every button: the dice, each chip on or off, the actions", () => {
        const buttons = classesOf(render(), "button");
        expect(buttons.length).toBeGreaterThan(ARCADE_GENERATOR.wheels.length);
        for (const classes of buttons) expect(classes).toMatch(TEXT_TOKEN);
        expect(COMPOSER_CLASSES.chipOff).toMatch(/\btext-foreground\b/);
        expect(COMPOSER_CLASSES.chipOn).toMatch(/\btext-primary-foreground\b/);
        // A locked reel's chip is disabled but stays at full contrast.
        expect(COMPOSER_CLASSES.chipOn).toContain("disabled:opacity-100");
    });

    it("uses readable secondary text and no inline colour", () => {
        const html = render();
        expect(html).not.toMatch(/style="/);
        expect(html).not.toMatch(/text-muted-foreground"/);
        expect(COMPOSER_CLASSES.hint).toContain("text-muted-strong");
        expect(COMPOSER_CLASSES.status).toContain("text-accent");
    });
});
