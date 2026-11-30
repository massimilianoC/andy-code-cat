import { describe, expect, it } from "vitest";
import { adminProjectListFiltersSchema } from "../admin";

describe("adminProjectListFiltersSchema", () => {
    it("accepts plain string filters", () => {
        expect(adminProjectListFiltersSchema.parse({ search: " shop ", ownerId: "65a1b2c3d4e5f60718293a4b", presetId: "landing-page" }))
            .toEqual({ search: "shop", ownerId: "65a1b2c3d4e5f60718293a4b", presetId: "landing-page" });
    });

    it("refuses objects that a query parser builds from `?presetId[$ne]=`", () => {
        expect(adminProjectListFiltersSchema.safeParse({ presetId: { $ne: "" } }).success).toBe(false);
        expect(adminProjectListFiltersSchema.safeParse({ search: { $gt: "" } }).success).toBe(false);
    });

    it("refuses an owner id that is not an ObjectId", () => {
        expect(adminProjectListFiltersSchema.safeParse({ ownerId: "abc" }).success).toBe(false);
    });
});
