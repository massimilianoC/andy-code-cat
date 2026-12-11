/** The Account Hub's edit (ACCOUNT_HUB_AND_PROJECT_TREE.md §9.1, AH1): names only, never the e-mail or roles. */
import { describe, expect, it } from "vitest";
import { updateMyAccountSchema } from "../account";
import { updateUserPreferencesSchema } from "../userPreferences";

describe("updateMyAccountSchema", () => {
    it("takes the space's name and the person's name, trimmed", () => {
        expect(updateMyAccountSchema.parse({ name: "  Studio Turing ", firstName: " Alan", lastName: "" })).toEqual({ name: "Studio Turing", firstName: "Alan", lastName: "" });
    });

    it("refuses an empty edit, an empty space name, and any other field", () => {
        expect(updateMyAccountSchema.safeParse({}).success).toBe(false);
        expect(updateMyAccountSchema.safeParse({ name: "   " }).success).toBe(false);
        expect(updateMyAccountSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
        expect(updateMyAccountSchema.safeParse({ name: "Ok", email: "a@b.test" }).success).toBe(false);
        expect(updateMyAccountSchema.safeParse({ firstName: "A", roles: ["superadmin"] }).success).toBe(false);
    });
});

describe("updateUserPreferencesSchema (the saved interface language, AH0)", () => {
    it("takes a language code, lower-cased", () => {
        expect(updateUserPreferencesSchema.parse({ preferredLanguage: "EN" })).toEqual({ preferredLanguage: "en" });
        expect(updateUserPreferencesSchema.safeParse({ preferredLanguage: "not a language!" }).success).toBe(false);
    });
});
