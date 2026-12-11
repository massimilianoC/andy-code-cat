"use client";

import { useTranslation } from "react-i18next";
import { AndySprite } from "@/components/brand/AndySprite";

/** Andy above the sign-in card: the 8-bit cat, the name and the tagline. */
export function AndyWelcome() {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col items-center text-center gap-2 mb-6">
            <AndySprite state="idle" scale={3} />
            <h1 className="text-2xl font-bold text-foreground tracking-tight">{t("brand.name")}</h1>
            <p className="text-sm font-medium text-primary">{t("brand.tagline")}</p>
        </div>
    );
}
