import { describe, expect, it } from "vitest";
import { isValidProjectName, projectNameFrom } from "../projectName";

describe("project name", () => {
    it("uses the description when long enough", () => {
        expect(projectNameFrom("  Bar   sport in centro  ", "Nuovo progetto")).toBe("Bar sport in centro");
    });
    it("falls back when the description is too short for a name", () => {
        expect(projectNameFrom("ok", "Nuovo progetto")).toBe("Nuovo progetto");
        expect(projectNameFrom("   ", "Nuovo progetto")).toBe("Nuovo progetto");
    });
    it("cuts at 64 characters", () => {
        expect(projectNameFrom("a".repeat(100), "x")).toHaveLength(64);
    });
    it("validates like the server (trimmed 3–80)", () => {
        expect(isValidProjectName(" ab ")).toBe(false);
        expect(isValidProjectName("abc")).toBe(true);
        expect(isValidProjectName("a".repeat(81))).toBe(false);
    });
});
