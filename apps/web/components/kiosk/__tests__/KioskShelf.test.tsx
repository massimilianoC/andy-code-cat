/**
 * The Libreria card in its two states (KIOSK_MODE.md §11, "In sviluppo"): a published item shows the
 * kiosk's card fields; the owner's work in progress is the same card, marked, without the fields that
 * describe a published game (record, NUOVO, author, date, cost, tags).
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { KioskCardField, KioskInProgressItemDto, KioskPublicItemDto } from "@andy-code-cat/contracts";
import { KioskShelf, KioskShelfCard } from "../KioskShelf";
import { kioskShelfEntries } from "@/lib/kiosk/kioskGuest";

const FIELDS: KioskCardField[] = ["description", "tags", "record", "newBadge", "author"];

const published: KioskPublicItemDto = {
    projectId: "a".repeat(24), title: "Neon Cat", synopsis: "Jump.", tags: ["platform"], coverUrl: null,
    publicUrl: "/p/aa11bb22/", leaderboard: true, record: { player: "ADA", score: 900 }, isNew: true, author: "Ada Lovelace",
};
const draft: KioskInProgressItemDto = {
    projectId: "b".repeat(24), title: "Bozza nel kiosk", synopsis: "Ancora in prova.", coverUrl: null, state: "update", updatedAt: "2026-12-09T10:00:00.000Z",
};

const card = (props: Partial<Parameters<typeof KioskShelfCard>[0]>) => renderToString(createElement(KioskShelfCard, {
    item: published, cardFields: FIELDS, lang: "it", focused: false, onOpen: () => undefined, onFocus: () => undefined, ...props,
}));

describe("KioskShelfCard", () => {
    it("shows a published item's card fields, unmarked", () => {
        const html = card({});
        expect(html).toContain("Neon Cat");
        expect(html).toContain("ADA");
        expect(html).toContain("kioskGuest.newBadge");
        expect(html).toContain("Ada Lovelace");
        expect(html).toMatch(/#(<!-- -->)?platform/);
        expect(html).not.toContain("kiosk.inProgress");
        expect(html).not.toContain("data-in-progress");
    });

    it("marks the owner's work in progress, with its state, and none of a published game's fields", () => {
        const html = card({ item: { ...draft, tags: ["platform"], record: { player: "ADA", score: 900 }, isNew: true, author: "Ada Lovelace" }, inProgress: "update" });
        expect(html).toContain("Bozza nel kiosk");
        expect(html).toContain("kiosk.inProgress<");
        expect(html).toContain("kiosk.inProgressUpdate");
        expect(html).toContain('data-in-progress="update"');
        expect(html).toContain("border-dashed");
        expect(html).toContain("Ancora in prova.");
        expect(html).not.toMatch(/ADA|kioskGuest\.newBadge|Ada Lovelace|platform/);
    });
});

describe("KioskShelf", () => {
    it("renders an In sviluppo card only for the entries the page gives it (the owner's)", () => {
        const render = (entries: ReturnType<typeof kioskShelfEntries>) => renderToString(createElement(KioskShelf, {
            entries, cardFields: FIELDS, focus: 0, createLabel: "Crea", lang: "it",
            onOpen: () => undefined, onOpenDraft: () => undefined, onCreate: () => undefined, onFocus: () => undefined,
        }));
        const owner = render(kioskShelfEntries([published], true, [{ ...draft, state: "draft" }]));
        expect(owner).toContain("kiosk.inProgressDraft");
        expect(owner.indexOf("Bozza nel kiosk")).toBeLessThan(owner.indexOf("Neon Cat"));
        const guest = render(kioskShelfEntries([published], true));
        expect(guest).not.toContain("kiosk.inProgress");
        expect(guest).not.toContain("Bozza nel kiosk");
    });
});
