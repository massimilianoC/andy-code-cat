"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { clearHits, focusHit, markHits } from "./findInPage";

/** Search box of the hub sidebar: highlights matches in the open section; Enter → next, Esc → clear. */
export function HubFind({ panelId, sectionKey }: { panelId: string; sectionKey: string }) {
    const { t } = useTranslation();
    const [query, setQuery] = useState("");
    const [count, setCount] = useState<number | null>(null);
    const hits = useRef<HTMLElement[]>([]);
    const index = useRef(0);

    useEffect(() => {
        const panel = document.getElementById(panelId);
        if (!panel) return;
        // Sections load their content asynchronously: search again once it has rendered.
        const timer = window.setTimeout(() => {
            hits.current = markHits(panel, query);
            index.current = 0;
            setCount(query.trim().length >= 2 ? hits.current.length : null);
            if (hits.current.length) focusHit(hits.current, 0);
        }, 250);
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
                placeholder={t("hubV2.find.placeholder")}
                aria-label={t("hubV2.find.placeholder")}
                className="h-8 border-border-strong bg-background pl-8 pr-14 text-label text-foreground"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && hits.current.length) {
                        event.preventDefault();
                        index.current = (index.current + 1) % hits.current.length;
                        focusHit(hits.current, index.current);
                    } else if (event.key === "Escape" && query) {
                        event.stopPropagation();
                        setQuery("");
                    }
                }}
            />
            {count !== null ? (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-caption text-faint">
                    {count === 0 ? t("hubV2.find.none") : count}
                </span>
            ) : null}
        </div>
    );
}
