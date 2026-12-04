"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
    Command,
    Copy,
    Euro,
    History,
    Keyboard,
    Lightbulb,
    Link2,
    Mic,
    MousePointerClick,
    Paperclip,
    PencilLine,
    Sparkles,
    Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import GuideBanner from "@/components/GuideBanner";

type Kind = "tip" | "shortcut" | "news";

interface Item {
    id: string;
    kind: Kind;
    icon: ReactNode;
}

/** Tips, shortcuts and news of the Guide tab: the one home of "Consigli & Novità" (owner, 2026-12-04). */
export const GUIDE_ITEMS: Item[] = [
    { id: "inspect", kind: "tip", icon: <MousePointerClick className="h-4 w-4" /> },
    { id: "edit", kind: "tip", icon: <PencilLine className="h-4 w-4" /> },
    { id: "natural", kind: "tip", icon: <Wand2 className="h-4 w-4" /> },
    { id: "duplicate", kind: "tip", icon: <Copy className="h-4 w-4" /> },
    { id: "versions", kind: "tip", icon: <History className="h-4 w-4" /> },
    { id: "attach", kind: "tip", icon: <Paperclip className="h-4 w-4" /> },
    { id: "voice", kind: "tip", icon: <Mic className="h-4 w-4" /> },
    { id: "slug", kind: "tip", icon: <Link2 className="h-4 w-4" /> },
    { id: "search", kind: "shortcut", icon: <Command className="h-4 w-4" /> },
    { id: "send", kind: "shortcut", icon: <Keyboard className="h-4 w-4" /> },
    { id: "newUi", kind: "news", icon: <Sparkles className="h-4 w-4" /> },
    { id: "costs", kind: "news", icon: <Euro className="h-4 w-4" /> },
    { id: "a11y", kind: "news", icon: <Lightbulb className="h-4 w-4" /> },
];

const STEPS = ["describe", "refine", "publish", "data"] as const;

const KIND_CLASS: Record<Kind, string> = {
    tip: "bg-primary/15 text-primary",
    shortcut: "bg-warning/15 text-warning",
    news: "bg-success/15 text-success",
};

const SEEN_KEY = "andy_guide_seen";

function readSeen(): string[] {
    try {
        return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[];
    } catch {
        return [];
    }
}

/** News not seen yet: the count shown on the Guide tab. */
export function unseenGuideNews(): number {
    const seen = readSeen();
    return GUIDE_ITEMS.filter((item) => item.kind === "news" && !seen.includes(item.id)).length;
}

export function GuideTab({ onSeen }: { onSeen?: () => void }) {
    const { t } = useTranslation();
    const [filter, setFilter] = useState<Kind | "all">("all");
    const [seen, setSeen] = useState<string[]>([]);

    // Opening the tab reads the news: they keep their "new" badge for this visit only.
    useEffect(() => {
        const before = readSeen();
        setSeen(before);
        try {
            localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(new Set([...before, ...GUIDE_ITEMS.map((item) => item.id)]))));
        } catch {
            /* private mode */
        }
        onSeen?.();
    }, [onSeen]);

    const items = GUIDE_ITEMS.filter((item) => filter === "all" || item.kind === filter);

    return (
        <div className="space-y-10">
            <section className="space-y-4">
                <h2 className="m-0 text-title font-semibold">{t("dashboardV2.guide.tutorialTitle")}</h2>
                <GuideBanner videoUrl="https://youtu.be/TQqWJOub7gQ" title={t("guide.title")} subtitle={t("guide.subtitle")} ctaLabel={t("guide.cta")} />
                <ol className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
                    {STEPS.map((step, index) => (
                        <li key={step} className="rounded-xl border border-solid border-border bg-surface p-4">
                            <div className="mb-2 flex items-center gap-2">
                                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-caption font-semibold text-primary-foreground">{index + 1}</span>
                                <span className="text-title-sm font-semibold">{t(`dashboardV2.guide.steps.${step}.title`)}</span>
                            </div>
                            <p className="m-0 text-label text-muted-strong">{t(`dashboardV2.guide.steps.${step}.body`)}</p>
                        </li>
                    ))}
                </ol>
            </section>

            <section className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <h2 className="m-0 text-title font-semibold">{t("dashboardV2.guide.tipsTitle")}</h2>
                    <div className="ml-auto flex flex-wrap gap-1.5">
                        {(["all", "tip", "shortcut", "news"] as const).map((kind) => (
                            <Button
                                key={kind}
                                type="button"
                                size="xs"
                                variant="outline"
                                className={cn("rounded-full", filter === kind ? "border-primary bg-primary/15 text-foreground" : "border-border-strong bg-transparent text-muted-strong")}
                                onClick={() => setFilter(kind)}
                            >
                                {t(`dashboardV2.guide.kind.${kind}`)}
                            </Button>
                        ))}
                    </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {items.map((item) => (
                        <article key={item.id} className="flex gap-3 rounded-xl border border-solid border-border bg-surface p-4">
                            <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", KIND_CLASS[item.kind])}>{item.icon}</span>
                            <div className="min-w-0">
                                <div className="mb-1 flex items-center gap-2">
                                    <span className="text-title-sm font-semibold">{t(`dashboardV2.guide.items.${item.id}.title`)}</span>
                                    {item.kind === "news" && !seen.includes(item.id) ? (
                                        <span className="rounded-full bg-success/15 px-1.5 text-caption font-medium text-success">{t("dashboardV2.guide.new")}</span>
                                    ) : null}
                                </div>
                                <p className="m-0 text-label leading-relaxed text-muted-strong">{t(`dashboardV2.guide.items.${item.id}.body`)}</p>
                            </div>
                        </article>
                    ))}
                </div>
            </section>
        </div>
    );
}
