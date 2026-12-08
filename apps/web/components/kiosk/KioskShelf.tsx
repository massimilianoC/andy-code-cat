"use client";

/**
 * The kiosk's shelf (docs/specs/KIOSK_MODE.md §5.3): the published items of the owner as large
 * cards, for touch, a keyboard or a gamepad (the page moves `focus`). The owner's colours arrive as
 * CSS custom properties on the page root (kioskThemeVars); the cards fall back to the app tokens.
 */

import { useTranslation } from "react-i18next";
import type { KioskPublicItemDto } from "@andy-code-cat/contracts";
import { Gamepad2, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { resolveKioskMediaUrl } from "@/lib/api/kiosks";

export const KIOSK_SHELF_COLUMNS = 3;

export function KioskShelf(props: {
    items: KioskPublicItemDto[];
    focus: number;
    onOpen: (item: KioskPublicItemDto) => void;
    onFocus: (index: number) => void;
}) {
    const { t } = useTranslation();
    const { items, focus, onOpen, onFocus } = props;

    if (!items.length) {
        return (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
                <Gamepad2 className="h-10 w-10 text-faint" />
                <p className="text-title font-semibold">{t("kiosk.emptyTitle")}</p>
                <p className="max-w-md text-body text-muted-strong">{t("kiosk.emptyBody")}</p>
            </div>
        );
    }

    return (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("kiosk.shelf")}>
            {items.map((item, index) => {
                const cover = resolveKioskMediaUrl(item.coverUrl);
                return (
                    <li key={item.projectId}>
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => onOpen(item)}
                            onFocus={() => onFocus(index)}
                            className={cn(
                                "flex h-full w-full flex-col items-stretch gap-0 overflow-hidden whitespace-normal rounded-2xl border-2 border-solid bg-surface p-0 text-left",
                                index === focus ? "border-[color:var(--kiosk-accent)] ring-2 ring-[color:var(--kiosk-accent)]" : "border-border",
                            )}
                        >
                            <span className="flex aspect-video w-full items-center justify-center bg-surface-2">
                                {cover ? (
                                    // eslint-disable-next-line @next/next/no-img-element -- public media of the API origin
                                    <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover" />
                                ) : (
                                    <Gamepad2 className="h-12 w-12 text-faint" />
                                )}
                            </span>
                            <span className="flex flex-1 flex-col gap-1.5 p-4">
                                <span className="flex items-center gap-2">
                                    <span className="flex-1 truncate text-title font-bold text-foreground">{item.title}</span>
                                    {item.leaderboard ? <Trophy className="h-4 w-4 shrink-0 text-warning" aria-label={t("kiosk.hasLeaderboard")} /> : null}
                                </span>
                                {item.synopsis ? <span className="line-clamp-2 text-body text-muted-strong">{item.synopsis}</span> : null}
                                {item.tags.length ? (
                                    <span className="flex flex-wrap gap-1.5 pt-1">
                                        {item.tags.slice(0, 4).map((tag) => (
                                            <span key={tag} className="rounded-full bg-surface-3 px-2 py-0.5 text-caption text-muted-strong">{tag}</span>
                                        ))}
                                    </span>
                                ) : null}
                            </span>
                        </Button>
                    </li>
                );
            })}
        </ul>
    );
}
