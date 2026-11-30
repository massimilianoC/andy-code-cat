import { describe, expect, it } from "vitest";
import { DATA_EXPORT_RESPONSIBILITY_VERSION, exportLayer1Schema } from "../assets";

describe("exportLayer1Schema — project data in the ZIP", () => {
    const accepted = { accepted: true, noticeVersion: DATA_EXPORT_RESPONSIBILITY_VERSION } as const;

    it("keeps the site-only export unchanged", () => {
        expect(exportLayer1Schema.parse({})).toEqual({});
        expect(exportLayer1Schema.safeParse({ includeData: false }).success).toBe(true);
    });

    it("accepts data only with the current declaration accepted", () => {
        expect(exportLayer1Schema.safeParse({ includeData: true, dataResponsibility: accepted }).success).toBe(true);
    });

    it("refuses data without the declaration, with an old one, or with accepted: false", () => {
        expect(exportLayer1Schema.safeParse({ includeData: true }).success).toBe(false);
        expect(exportLayer1Schema.safeParse({ includeData: true, dataResponsibility: { ...accepted, noticeVersion: "2020-01-01" } }).success).toBe(false);
        expect(exportLayer1Schema.safeParse({ includeData: true, dataResponsibility: { ...accepted, accepted: false } }).success).toBe(false);
        expect(exportLayer1Schema.safeParse({ includeData: true, dataResponsibility: { ...accepted, extra: 1 } }).success).toBe(false);
    });
});
