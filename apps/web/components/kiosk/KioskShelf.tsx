"use client";

/**
 * The kiosk's Libreria view (docs/specs/KIOSK_MODE.md §5.3, §12.6 K3): the published items as
 * cards in the ProjectCardV2 look (cover filling the card, title over a dark gradient), with the
 * card fields the owner turned on, for touch, a keyboard or a gamepad (the page moves `focus`). With
 * Crea on, the first card opens the composer. The signed-in owner also sees their work in progress
 * in the kiosk (§11, "In sviluppo"): the same card, marked, opening the workspace. The owner's
 * colours arrive as CSS custom properties on the page root (kioskThemeVars); the cards fall back to
 * the app tokens.
 */

import { useTranslation } from "react-i18next";
import type { KioskCardField, KioskInProgressItemDto, KioskInProgressState, KioskPublicItemDto } from "@andy-code-cat/contracts";
import { Gamepad2, Hammer, Plus, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { kioskDraftStateKey, type KioskShelfEntry } from "@/lib/kiosk/kioskGuest";
import { KioskItemCover } from "./KioskItemCover";

export const KIOSK_SHELF_COLUMNS = 3;

const CARD = "relative block aspect-[4/3] h-auto w-full overflow-hidden whitespace-normal rounded-xl border-2 border-solid bg-card p-0 text-left";

/** What one shelf card shows: a published item, or (with `inProgress`) the owner's work on one. */
type ShelfCardItem = Pick<KioskPublicItemDto, "projectId" | "title" | "synopsis" | "coverUrl"> & Partial<KioskPublicItemDto>;

/**
 * One Libreria card. `inProgress` marks the owner's work in progress ("In sviluppo"): a badge and the
 * state line instead of the published card fields (record, NUOVO, author, date, cost, tags), and a
 * dashed border, so it never reads as something guests can play.
 */
export function KioskShelfCard(props: {
    item: ShelfCardItem;
    cardFields: readonly KioskCardField[];
    lang: "it" | "en";
    focused: boolean;
    inProgress?: KioskInProgressState;
    onOpen: () => void;
    onFocus: () => void;
}) {
    const { t } = useTranslation();
    const { item, cardFields, lang, focused, inProgress, onOpen, onFocus } = props;
    const shows = (field: KioskCardField) => cardFields.includes(field);
    const locale = lang === "en" ? "en-GB" : "it-IT";
    const ring = focused ? "border-[color:var(--kiosk-accent)] ring-2 ring-[color:var(--kiosk-accent)]" : "border-border-strong hover:border-primary/60";
    const meta = inProgress ? "" : [
        shows("author") && item.author ? item.author : null,
        shows("date") && item.publishedAt ? new Date(item.publishedAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : null,
        shows("cost") && typeof item.costEur === "number" ? item.costEur.toLocaleString(locale, { style: "currency", currency: "EUR" }) : null,
    ].filter(Boolean).join(" · ");
    const tags = inProgress ? [] : item.tags ?? [];
    return (
        <Button type="button" variant="ghost" onClick={onOpen} onFocus={onFocus} data-in-progress={inProgress}
            className={cn(CARD, "group", ring, inProgress && "border-dashed")}>
            <KioskItemCover item={item} className={inProgress ? "opacity-70" : undefined} />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
            <span className="pointer-events-none absolute left-3 top-3 flex gap-1.5">
                {inProgress ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-black/80 px-2.5 py-0.5 text-caption font-bold text-warning">
                        <Hammer className="h-3 w-3" aria-hidden />{t("kiosk.inProgress")}
                    </span>
                ) : null}
                {!inProgress && shows("newBadge") && item.isNew ? <span className="rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-bold text-warning">{t("kioskGuest.newBadge")}</span> : null}
                {!inProgress && shows("record") && item.record ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-caption font-medium text-white">
                        <Trophy className="h-3 w-3 text-warning" aria-hidden />{item.record.player} {item.record.score.toLocaleString(locale)}
                    </span>
                ) : null}
            </span>
            <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-1 px-3.5 pb-3">
                <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-title-sm font-semibold text-white">{item.title}</span>
                    {!inProgress && item.leaderboard && shows("record") && !item.record ? <Trophy className="h-4 w-4 shrink-0 text-warning" aria-label={t("kiosk.hasLeaderboard")} /> : null}
                </span>
                {inProgress ? <span className="truncate text-caption text-white/80">{t(kioskDraftStateKey(inProgress))}</span> : null}
                {shows("description") && item.synopsis ? <span className="line-clamp-2 text-caption text-white/80">{item.synopsis}</span> : null}
                {meta ? <span className="truncate text-caption text-white/70">{meta}</span> : null}
                {shows("tags") && tags.length ? (
                    <span className="flex flex-wrap gap-1">
                        {tags.slice(0, 4).map((tag) => <span key={tag} className="rounded-full bg-black/60 px-2 py-0.5 text-caption text-white/80">#{tag}</span>)}
                    </span>
                ) : null}
            </span>
        </Button>
    );
}

export function KioskShelf(props: {
    entries: KioskShelfEntry[];
    cardFields: readonly KioskCardField[];
    focus: number;
    createLabel: string;
    lang: "it" | "en";
    onOpen: (item: KioskPublicItemDto) => void;
    /** An "In sviluppo" card: the owner's workspace for that project. */
    onOpenDraft?: (item: KioskInProgressItemDto) => void;
    onCreate: () => void;
    onFocus: (index: number) => void;
}) {
    const { t } = useTranslation();
    const { entries, cardFields, focus, createLabel, lang, onOpen, onOpenDraft, onCreate, onFocus } = props;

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
                if (entry.kind === "draft") {
                    const { item } = entry;
                    return (
                        <li key={`draft-${item.projectId}`}>
                            <KioskShelfCard item={item} cardFields={cardFields} lang={lang} focused={index === focus} inProgress={item.state}
                                onOpen={() => onOpenDraft?.(item)} onFocus={() => onFocus(index)} />
                        </li>
                    );
                }
                const { item } = entry;
                return (
                    <li key={item.projectId}>
                        <KioskShelfCard item={item} cardFields={cardFields} lang={lang} focused={index === focus}
                            onOpen={() => onOpen(item)} onFocus={() => onFocus(index)} />
                    </li>
                );
            })}
        </ul>
    );
}
