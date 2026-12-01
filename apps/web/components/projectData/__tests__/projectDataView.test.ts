import { describe, it, expect } from "vitest";
import { cellText, localDayRange, pageCount, previewOfData, prettyJson, tableColumns, visibleRange } from "../projectDataView";

describe("project data panel view helpers", () => {
    it("previews a record on one line, nested values as JSON, cut to the limit", () => {
        expect(previewOfData({ player: "ANA", score: 10 })).toBe("player: ANA · score: 10");
        expect(previewOfData({ message: "two\nlines   here", meta: { a: 1 }, empty: null })).toBe("message: two lines here · meta: {\"a\":1} · empty: —");
        const long = previewOfData({ text: "x".repeat(500) }, 20);
        expect(long).toHaveLength(20);
        expect(long.endsWith("…")).toBe(true);
        expect(previewOfData({})).toBe("");
    });

    it("counts pages and the visible range", () => {
        expect(pageCount(0, 25)).toBe(1);
        expect(pageCount(25, 25)).toBe(1);
        expect(pageCount(26, 25)).toBe(2);
        expect(visibleRange(1, 25, 0)).toEqual({ from: 0, to: 0 });
        expect(visibleRange(1, 25, 7)).toEqual({ from: 1, to: 7 });
        expect(visibleRange(2, 25, 60)).toEqual({ from: 26, to: 50 });
        expect(visibleRange(3, 25, 60)).toEqual({ from: 51, to: 60 });
    });

    it("pretty-prints JSON with two spaces", () => {
        expect(prettyJson({ a: [1] })).toBe("{\n  \"a\": [\n    1\n  ]\n}");
    });
});

describe("tableColumns", () => {
    const groups = [
        { id: "contatti", columns: [{ key: "nome", label: "Nome" }, { key: "email", label: "E-mail" }] },
        { id: "prenota", columns: [{ key: "data", label: "Data" }, { key: "email", label: "E-mail" }] },
    ];

    it("is empty when the records have no flat row", () => {
        expect(tableColumns(groups, "", [undefined, undefined])).toEqual([]);
    });

    it("uses the selected group's declared columns, then extra keys from the rows", () => {
        expect(tableColumns(groups, "contatti", [{ email: "a@b.it", nome: "Ada", privacyNoticeVersion: "1" }])).toEqual([
            { key: "nome", label: "Nome" },
            { key: "email", label: "E-mail" },
            { key: "privacyNoticeVersion", label: "privacyNoticeVersion" },
        ]);
    });

    it("merges every group's columns without duplicates when no group is selected", () => {
        expect(tableColumns(groups, "", [{}]).map((column) => column.key)).toEqual(["nome", "email", "data"]);
    });
});

describe("cellText", () => {
    it("shows a dash for empty values and one line for text", () => {
        expect(cellText(undefined)).toBe("—");
        expect(cellText("")).toBe("—");
        expect(cellText("due\nrighe")).toBe("due righe");
        expect(cellText(3)).toBe("3");
        expect(cellText({ a: 1 })).toBe('{"a":1}');
    });
});

describe("localDayRange", () => {
    it("turns local days into an inclusive range of instants, ignoring empty or malformed days", () => {
        const range = localDayRange("2026-12-01", "2026-12-02");
        expect(new Date(range.from!).getTime()).toBe(new Date("2026-12-01T00:00:00").getTime());
        expect(new Date(range.to!).getTime()).toBe(new Date("2026-12-02T23:59:59.999").getTime());
        expect(localDayRange("", "")).toEqual({});
        expect(localDayRange("12/01/2026", "")).toEqual({});
    });
});
