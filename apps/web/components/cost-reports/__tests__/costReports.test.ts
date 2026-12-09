import { describe, expect, it } from "vitest";
import itJson from "@/i18n/it.json";
import enJson from "@/i18n/en.json";
import { activeSection } from "@/components/admin-v2/adminSections";
import { costReportHref } from "@/lib/api/costStatements";
import { currentPeriod, formatCents, formatEur, kindKey, shiftPeriod } from "../format";

function keysOf(value: unknown, prefix = ""): string[] {
    if (value === null || typeof value !== "object") return [prefix];
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => keysOf(child, prefix ? `${prefix}.${key}` : key));
}

describe("cost report formatting", () => {
    it("formats micro-euros with integer arithmetic, per language", () => {
        expect(formatEur(1_750_000, "it")).toBe("1,75 €");
        expect(formatEur(1_750_000, "en")).toBe("€1.75");
        expect(formatEur(123, "it", 6)).toBe("0,000123 €");
        expect(formatCents(186, "it")).toBe("1,86 €");
    });

    it("computes the Europe/Rome month and moves across years", () => {
        expect(currentPeriod(new Date("2026-11-30T23:30:00.000Z"))).toBe("2026-12");
        expect(currentPeriod(new Date("2026-12-31T23:30:00.000Z"))).toBe("2027-01");
        expect(shiftPeriod("2027-01", -1)).toBe("2026-12");
        expect(shiftPeriod("2026-12", 1)).toBe("2027-01");
    });

    it("links the account's report and the superadmin's report of an account", () => {
        expect(costReportHref("2026-12")).toBe("/dashboard/reports/costs/2026-12");
        expect(costReportHref("2026-12", "abc")).toBe("/dashboard/reports/costs/2026-12/abc");
    });
});

describe("cost report copy", () => {
    it("has the same keys in Italian and English", () => {
        expect(keysOf((itJson as Record<string, unknown>).costReports).sort()).toEqual(keysOf((enJson as Record<string, unknown>).costReports).sort());
        expect((itJson as { adminV2: { sections: Record<string, unknown> } }).adminV2.sections.costReports).toBeTruthy();
        expect((enJson as { adminV2: { sections: Record<string, unknown> } }).adminV2.sections.costReports).toBeTruthy();
    });

    it("names every ledger resource type", () => {
        const kinds = (itJson as { costReports: { kinds: Record<string, string> } }).costReports.kinds;
        for (const type of ["llm.chat", "llm.background", "llm.didactic.ask", "image.gen", "video.gen", "platform.fixed"]) {
            expect(kinds[kindKey(type).replace("costReports.kinds.", "")]).toBeTruthy();
        }
    });
});

describe("admin section", () => {
    it("maps the cost reports route to its own section, not to Costi e tariffe", () => {
        expect(activeSection("/admin/cost-reports", null)?.key).toBe("costReports");
        expect(activeSection("/admin/costs", null)?.key).toBe("costs");
    });
});
