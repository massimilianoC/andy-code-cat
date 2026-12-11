/**
 * The interface language, saved on the account (ACCOUNT_HUB_AND_PROJECT_TREE.md §9, AH0): a choice
 * is applied at once, kept in this browser and, when signed in, stored in the account's preferences
 * (`UserPreferences.preferredLanguage`), so the next sign-in on any browser opens in it. Before the
 * user chooses, the browser's language is used.
 */
import i18n from "@/lib/i18n";
import { getUserPreferences, updateUserPreferences } from "@/lib/api/preferences";

export const UI_LANGUAGES = ["it", "en"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];

/** The browser's copy of the choice, read before the account answers (I18nProvider). */
export const LANGUAGE_STORAGE_KEY = "andy_lang";

/** A language code the interface speaks ("en-GB" → "en"), or null. */
export function toUiLanguage(value: unknown): UiLanguage | null {
    if (typeof value !== "string") return null;
    const base = value.trim().toLowerCase().split("-")[0];
    return (UI_LANGUAGES as readonly string[]).includes(base ?? "") ? (base as UiLanguage) : null;
}

/** The language the interface shows now. */
export function currentUiLanguage(): UiLanguage {
    return toUiLanguage(i18n.language) ?? "it";
}

function applyLocally(language: UiLanguage): void {
    try {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
        // Private mode or storage full: the account keeps the choice.
    }
    if (currentUiLanguage() !== language) void i18n.changeLanguage(language);
}

/**
 * The user's choice: shown at once and kept in this browser; saved on the account when a token is
 * given. Resolves false when the account could not be saved (the choice still holds here).
 */
export async function chooseLanguage(language: UiLanguage, token?: string | null): Promise<boolean> {
    applyLocally(language);
    if (!token) return true;
    try {
        await updateUserPreferences(token, { preferredLanguage: language });
        return true;
    } catch {
        return false;
    }
}

/** After sign-in or on load: the account's saved language, when it has one, wins over the browser's. */
export async function applySavedLanguage(token: string): Promise<UiLanguage | null> {
    try {
        const { preferences } = await getUserPreferences(token);
        const saved = toUiLanguage(preferences.preferredLanguage);
        if (saved) applyLocally(saved);
        return saved;
    } catch {
        return null;
    }
}
