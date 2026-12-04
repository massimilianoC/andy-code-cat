import { describe, expect, it } from "vitest";
import { searchEntries, type SearchEntry } from "../searchEntries";

const entries: SearchEntry[] = [
    { kind: "template", id: "t1", label: "Pasticceria vetrina" },
    { kind: "project", id: "p1", label: "Pasticceria Aurora" },
    { kind: "project", id: "p2", label: "La mia pàsticceria" },
    { kind: "project", id: "p3", label: "Studio legale" },
];

describe("searchEntries", () => {
    it("returns nothing for an empty query", () => {
        expect(searchEntries(entries, "  ")).toEqual([]);
    });

    it("ignores case and accents, lists projects before templates", () => {
        expect(searchEntries(entries, "PASTI").map((e) => e.id)).toEqual(["p1", "p2", "t1"]);
    });

    it("prefers word starts over inner matches", () => {
        const list: SearchEntry[] = [
            { kind: "project", id: "a", label: "Bistudio" },
            { kind: "project", id: "b", label: "Studio" },
        ];
        expect(searchEntries(list, "studio").map((e) => e.id)).toEqual(["b", "a"]);
    });

    it("ranks admin sections with templates and finds them by keyword after name matches", () => {
        const list: SearchEntry[] = [
            { kind: "admin", id: "/admin/users", label: "Utenti", keywords: "account ruoli password" },
            { kind: "project", id: "p", label: "Utenti felici" },
            { kind: "admin", id: "/admin/config", label: "Impostazioni", keywords: "utenti limiti" },
        ];
        expect(searchEntries(list, "utenti").map((e) => e.id)).toEqual(["p", "/admin/users", "/admin/config"]);
        expect(searchEntries(list, "password").map((e) => e.id)).toEqual(["/admin/users"]);
    });
});
