"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { clearHits, focusHit, markHits } from "@/components/hub-v2/findInPage";

/**
 * "Cerca una funzione" of the console (UI_DESIGN_SYSTEM.md §5 FindInPage): highlights matches in the
 * open section (Enter → next, Esc → clear) and tells the sidebar the query, so the sections whose
 * name or keywords match are marked too.
 */
export function AdminFind({
    panelId,
    sectionKey,
    query,
    onQueryChange,
}: {
    panelId: string;
    sectionKey: string;
    query: string;
    onQueryChange: (query: string) => void;
}) {
    const { t } = useTranslation();
    const [count, setCount] = useState<number | null>(null);
    const hits = useRef<HTMLElement[]>([]);
    const index = useRef(0);

    useEffect(() => {
        const panel = document.getElementById(panelId);
        if (!panel) return;
        // Admin pages load their data asynchronously: search again once they have rendered.
        const timer = window.setTimeout(() => {
            hits.current = markHits(panel, query);
            index.current = 0;
            setCount(query.trim().length >= 2 ? hits.current.length : null);
            if (hits.current.length) focusHit(hits.current, 0);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [query, sectionKey, panelId]);

    useEffect(() => () => {
        const panel = document.getElementById(panelId);
        if (panel) clearHits(panel);
    }, [panelId]);

    return (
        <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input
                value={query}
                placeholder={t("adminV2.find.placeholder")}
                aria-label={t("adminV2.find.placeholder")}
                className="h-8 border-border-strong bg-background pl-8 pr-16 text-label text-foreground"
                onChange={(event) => onQueryChange(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && hits.current.length) {
                        event.preventDefault();
                        index.current = (index.current + 1) % hits.current.length;
                        focusHit(hits.current, index.current);
                    } else if (event.key === "Escape" && query) {
                        event.stopPropagation();
                        onQueryChange("");
                    }
                }}
            />
            {count !== null ? (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-caption text-faint">
                    {count === 0 ? t("adminV2.find.none") : t("adminV2.find.here", { count })}
                </span>
            ) : null}
        </div>
    );
}
