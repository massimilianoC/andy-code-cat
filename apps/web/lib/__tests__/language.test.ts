/**
 * The interface language saved on the account (ACCOUNT_HUB_AND_PROJECT_TREE.md §9, AH0): a choice
 * shows at once, stays in this browser and, signed in, is saved on the account; at sign-in the
 * account's saved choice is applied.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/lib/i18n";
import { applySavedLanguage, chooseLanguage, toUiLanguage, LANGUAGE_STORAGE_KEY } from "@/lib/language";

const account = vi.hoisted(() => ({
    saved: [] as Array<{ token: string; input: unknown }>,
    stored: {} as Record<string, unknown>,
}));

vi.mock("@/lib/api/preferences", () => ({
    updateUserPreferences: vi.fn(async (token: string, input: unknown) => {
        account.saved.push({ token, input });
        return { preferences: { ...account.stored, ...(input as object) } };
    }),
    getUserPreferences: vi.fn(async () => ({ preferences: account.stored })),
}));

const storage = new Map<string, string>();
vi.stubGlobal("window", { localStorage: { setItem: (k: string, v: string) => storage.set(k, v), getItem: (k: string) => storage.get(k) ?? null } });
const saved = account.saved;

beforeEach(async () => {
    saved.length = 0;
    account.stored = {};
    storage.clear();
    await i18n.changeLanguage("it");
});

describe("toUiLanguage", () => {
    it("keeps the languages the interface speaks, by their base code", () => {
        expect(toUiLanguage("en")).toBe("en");
        expect(toUiLanguage("en-GB")).toBe("en");
        expect(toUiLanguage("IT")).toBe("it");
        expect(toUiLanguage("fr")).toBeNull();
        expect(toUiLanguage(undefined)).toBeNull();
    });
});

describe("chooseLanguage", () => {
    it("signed in: shows the language, keeps it in the browser and saves it on the account", async () => {
        expect(await chooseLanguage("en", "tok")).toBe(true);
        expect(i18n.language).toBe("en");
        expect(storage.get(LANGUAGE_STORAGE_KEY)).toBe("en");
        expect(saved).toEqual([{ token: "tok", input: { preferredLanguage: "en" } }]);
    });

    it("signed out: shows and keeps it here, saves nothing", async () => {
        expect(await chooseLanguage("en", null)).toBe(true);
        expect(i18n.language).toBe("en");
        expect(saved).toEqual([]);
    });
});

describe("applySavedLanguage", () => {
    it("applies the account's saved language", async () => {
        account.stored = { preferredLanguage: "en" };
        expect(await applySavedLanguage("tok")).toBe("en");
        expect(i18n.language).toBe("en");
        expect(storage.get(LANGUAGE_STORAGE_KEY)).toBe("en");
    });

    it("leaves the language alone when the account has not chosen one", async () => {
        expect(await applySavedLanguage("tok")).toBeNull();
        expect(i18n.language).toBe("it");
        expect(storage.has(LANGUAGE_STORAGE_KEY)).toBe(false);
    });
});
