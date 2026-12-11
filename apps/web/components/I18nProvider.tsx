"use client";

import { useEffect, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import i18n from "@/lib/i18n";
import { LANGUAGE_STORAGE_KEY, applySavedLanguage, toUiLanguage } from "@/lib/language";
import { getToken } from "@/lib/token-store";

/**
 * Wraps the app with the i18next provider.
 * i18n is initialised with lng:"it" so server and client render identically
 * (avoiding hydration mismatch). After mount we apply the stored preference.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
    useEffect(() => {
        // Apply stored language after hydration completes: this browser's copy of the choice, else
        // the browser's language; then the account's saved choice, when signed in (lib/language.ts).
        const lang = toUiLanguage(localStorage.getItem(LANGUAGE_STORAGE_KEY)) ?? toUiLanguage(navigator.language) ?? "it";
        if (i18n.language !== lang) {
            i18n.changeLanguage(lang);
        }
        const token = getToken();
        if (token) void applySavedLanguage(token);

        // Keep <html lang="..."> in sync with the active language
        const update = () => {
            document.documentElement.lang = i18n.language?.split("-")[0] ?? "it";
        };
        update();
        i18n.on("languageChanged", update);
        return () => i18n.off("languageChanged", update);
    }, []);

    return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}
