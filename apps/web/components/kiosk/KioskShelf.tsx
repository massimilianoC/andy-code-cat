"use client";

/**
 * The kiosk's Libreria view (docs/specs/KIOSK_MODE.md §5.3, §12.6 K3): the published items as
 * cards in the ProjectCardV2 look (cover filling the card, title over a dark gradient), with the
 * card fields the owner turned on, for touch, a keyboard or a gamepad (the page moves `focus`). With
 * Crea on, the first card opens the composer. The owner's colours arrive as CSS custom properties on
 * the page root (kioskThemeVars); the cards fall back to the app tokens.
 */

import { useTranslation } from "react-i18next";
import type { KioskCardField, KioskPublicItemDto } from "@andy-code-cat/contracts";
import { Gamepad2, Plus, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { projectCardGradient } from "@/components/dashboard-v2/ProjectCardV2";
import { cn } from "@/lib/utils";
import { resolveKioskMediaUrl } from "@/lib/api/kiosks";
import type { KioskShelfEntry } from "@/lib/kiosk/kioskGuest";

export const KIOSK_SHELF_COLUMNS = 3;

const CARD = "relative block aspect-[4/3] h-auto w-full overflow-hidden whitespace-normal rounded-xl border-2 border-solid bg-card p-0 text-left";

export function KioskShelf(props: {
    entries: KioskShelfEntry[];
    cardFields: readonly KioskCardField[];
    focus: number;
    createLabel: string;
    lang: "it" | "en";
    onOpen: (item: KioskPublicItemDto) => void;
    onCreate: () => void;
    onFocus: (index: number) => void;
}) {
    const { t } = useTranslation();
    const { entries, cardFields, focus, createLabel, lang, onOpen, onCreate, onFocus } = props;
    const shows = (field: KioskCardField) => cardFields.includes(field);
    const locale = lang === "en" ? "en-GB" : "it-IT";

    if (!entries.length) {
        return (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
                <Gamepad2 className="h-10 w-10 text-faint" />
                <p className="text-title font-semibold">{t("kiosk.emptyTitle")}</p>
                <p className="max-w-md text-body text-muted-strong">{t("kiosk.emptyBody")}</p>
            </div>
        );
    }

    const ring = (index: number) => (index === focus ? "border-[color:var(--kiosk-accent)] ring-2 ring-[color:var(--kiosk-accent)]" : "border-border-strong hover:border-primary/60");

    return (
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("kiosk.shelf")}>
            {entries.map((entry, index) => {
                if (entry.kind === "create") {
                    return (
                        <li key="create">
                            <Button type="button" variant="ghost" onClick={onCreate} onFocus={() => onFocus(index)}
                                className={cn(CARD, "flex flex-col items-center justify-center gap-2 border-dashed bg-surface-2 text-center", ring(index))}>
                                <span className="grid h-14 w-14 place-items-center rounded-full bg-[color:var(--kiosk-accent)] text-primary-foreground"><Plus className="h-7 w-7" /></span>
                                <span className="text-title font-bold text-foreground">{createLabel}</span>
                                <span className="px-6 text-body text-muted-strong">{t("kioskGuest.createCardHint")}</span>
                            </Button>
                        </li>
                    );
                }
                const { item } = entry;
                const cover = resolveKioskMediaUrl(item.coverUrl);
                const meta = [
                    shows("author") && item.author ? item.author : null,
                    shows("date") && item.publishedAt ? new Date(item.publishedAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : null,
                    shows("cost") && typeof item.costEur === "number" ? item.costEur.toLocaleString(locale, { style: "currency", currency: "EUR" }) : null,
                ].filter(Boolean).join(" · ");
                return (
                    <li key={item.projectId}>
                        <Button type="button" variant="ghost" onClick={() => onOpen(item)} onFocus={() => onFocus(index)} className={cn(CARD, "group", ring(index))}>
                            {cover ? (
                                // eslint-disable-next-line @next/next/no-img-element -- public media of the API origin
                                <img src={cover} alt="" loading="lazy" className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-top" />
                            ) : (
                                <span className={cn("absolute inset-0 flex items-center justify-center bg-gradient-to-br", projectCardGradient(item.projectId))}>
                                    <span className="select-none text-8xl font-bold text-white/40">{item.title.charAt(0).toUpperCase()}</span>
                                </span>
                            )}
                            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
                            <span className="pointer-events-none absolute left-3 top-3 flex gap-1.5">
                                {shows("newBadge") && item.isNew ? <span className="rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-bold text-warning">{t("kioskGuest.newBadge")}</span> : null}
                                {shows("record") && item.record ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-medium text-white">
                                        <Trophy className="h-3 w-3 text-warning" aria-hidden />{item.record.player} {item.record.score.toLocaleString(locale)}
                                    </span>
                                ) : null}
                            </span>
                            <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-1 px-3.5 pb-3">
                                <span className="flex items-center gap-2">
                                    <span className="min-w-0 flex-1 truncate text-title-sm font-semibold text-white">{item.title}</span>
                                    {item.leaderboard && shows("record") && !item.record ? <Trophy className="h-4 w-4 shrink-0 text-warning" aria-label={t("kiosk.hasLeaderboard")} /> : null}
                                </span>
                                {shows("description") && item.synopsis ? <span className="line-clamp-2 text-caption text-white/80">{item.synopsis}</span> : null}
                                {meta ? <span className="truncate text-caption text-white/70">{meta}</span> : null}
                                {shows("tags") && item.tags.length ? (
                                    <span className="flex flex-wrap gap-1">
                                        {item.tags.slice(0, 4).map((tag) => <span key={tag} className="rounded-full bg-black/60 px-2 py-0.5 text-caption text-white/80">#{tag}</span>)}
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
