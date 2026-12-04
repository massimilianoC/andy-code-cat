"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderOpen, LayoutTemplate, Search, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchEntries, type SearchEntry } from "./searchEntries";

interface AppSearchProps {
    entries: SearchEntry[];
    onPick: (entry: SearchEntry) => void;
}

/**
 * The wide search of the global bar: projects and templates by name. ⌘K / Ctrl+K focuses it,
 * Enter opens the first result, arrows move, Esc clears.
 */
export function AppSearch({ entries, onPick }: AppSearchProps) {
    const { t } = useTranslation();
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const boxRef = useRef<HTMLDivElement>(null);
    const results = useMemo(() => searchEntries(entries, query), [entries, query]);

    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                inputRef.current?.focus();
                inputRef.current?.select();
            }
        }
        function onDown(event: MouseEvent) {
            if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
        }
        window.addEventListener("keydown", onKey);
        document.addEventListener("mousedown", onDown);
        return () => {
            window.removeEventListener("keydown", onKey);
            document.removeEventListener("mousedown", onDown);
        };
    }, []);

    function pick(entry: SearchEntry) {
        onPick(entry);
        setQuery("");
        setOpen(false);
        inputRef.current?.blur();
    }

    return (
        <div ref={boxRef} className="relative w-full max-w-xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input
                ref={inputRef}
                value={query}
                placeholder={t("shell.search.placeholder")}
                aria-label={t("shell.search.placeholder")}
                className="h-8 border-border-strong bg-background pl-9 pr-3 text-label sm:pr-14 text-foreground"
                onFocus={() => setOpen(true)}
                onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                    setOpen(true);
                }}
                onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setActive((i) => Math.min(i + 1, results.length - 1));
                    } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setActive((i) => Math.max(i - 1, 0));
                    } else if (event.key === "Enter" && results[active]) {
                        event.preventDefault();
                        pick(results[active]);
                    } else if (event.key === "Escape") {
                        setQuery("");
                        setOpen(false);
                        inputRef.current?.blur();
                    }
                }}
            />
            <kbd className="pointer-events-none absolute right-2.5 hidden sm:block top-1/2 -translate-y-1/2 rounded border border-border-strong px-1.5 text-caption text-faint border-solid">
                ⌘K
            </kbd>
            {open && query.trim().length > 0 ? (
                <div className="absolute left-0 right-0 top-10 z-50 overflow-hidden rounded-lg border border-border-strong bg-popover p-1 shadow-2xl border-solid">
                    {results.length === 0 ? (
                        <p className="px-3 py-2 text-label text-muted-strong">{t("shell.search.empty")}</p>
                    ) : (
                        results.map((entry, index) => (
                            <Button
                                key={`${entry.kind}:${entry.id}`}
                                type="button"
                                variant="ghost"
                                className={`h-9 w-full justify-start gap-2 px-2.5 text-label font-normal ${index === active ? "bg-secondary" : "bg-transparent"}`}
                                onMouseEnter={() => setActive(index)}
                                onClick={() => pick(entry)}
                            >
                                {entry.kind === "project" ? (
                                    <FolderOpen className="h-4 w-4 text-faint" />
                                ) : entry.kind === "admin" ? (
                                    <ShieldCheck className="h-4 w-4 text-faint" />
                                ) : (
                                    <LayoutTemplate className="h-4 w-4 text-faint" />
                                )}
                                <span className="flex-1 truncate text-left">{entry.label}</span>
                                <span className="text-caption text-faint">
                                    {t(`shell.search.${entry.kind}`)}
                                </span>
                            </Button>
                        ))
                    )}
                </div>
            ) : null}
        </div>
    );
}
