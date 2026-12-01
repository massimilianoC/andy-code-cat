"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectDataExportEntryDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { listProjectDataExports } from "@/lib/api/projectData";

interface ExportRegisterListProps {
    projectId: string;
    token: string;
    active: boolean;
}

/** DATI → Export: who downloaded which view of the project's data, newest first. Never the content. */
export function ExportRegisterList({ projectId, token, active }: ExportRegisterListProps) {
    const { t, i18n } = useTranslation();
    const [items, setItems] = useState<ProjectDataExportEntryDto[]>([]);
    const [next, setNext] = useState<string | undefined>();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async (before?: string) => {
        setLoading(true);
        setError(null);
        try {
            const page = await listProjectDataExports(token, projectId, { limit: 25, before });
            setItems((current) => (before ? [...current, ...page.items] : page.items));
            setNext(page.nextBefore);
        } catch {
            setError(t("hub.loadError"));
        } finally {
            setLoading(false);
        }
    }, [projectId, t, token]);

    useEffect(() => {
        if (active && token) void load();
    }, [active, token, load]);

    const date = (iso?: string) => (iso ? new Date(iso).toLocaleString(i18n.language || undefined) : "");
    const describe = (entry: ProjectDataExportEntryDto) => {
        const parts: string[] = [];
        if (entry.groupId) parts.push(t("hub.data.register.group", { group: entry.groupId }));
        if (entry.filter.search) parts.push(t("hub.data.register.search", { search: entry.filter.search }));
        if (entry.filter.from || entry.filter.to) parts.push(t("hub.data.register.range", { from: date(entry.filter.from) || "…", to: date(entry.filter.to) || "…" }));
        if (entry.filter.subject) parts.push(t("hub.data.register.subject"));
        return parts.join(" · ") || t("hub.data.register.all");
    };

    return (
        <section className="space-y-2" aria-labelledby="hub-export-register">
            <h3 id="hub-export-register" className="text-sm font-semibold text-foreground">{t("hub.data.register.title")}</h3>
            <p className="text-xs text-muted-foreground">{t("hub.data.register.hint")}</p>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            {items.length === 0 && !loading ? (
                <p className="text-sm text-muted-foreground">{t("hub.data.register.empty")}</p>
            ) : (
                <div className="overflow-auto rounded-md border border-border">
                    <table className="w-full text-sm">
                        <caption className="sr-only">{t("hub.data.register.title")}</caption>
                        <thead className="bg-muted text-muted-foreground text-xs">
                            <tr>
                                <th scope="col" className="text-left font-medium px-3 py-2 whitespace-nowrap">{t("hub.data.register.at")}</th>
                                <th scope="col" className="text-left font-medium px-3 py-2">{t("hub.data.register.what")}</th>
                                <th scope="col" className="text-left font-medium px-3 py-2">{t("hub.data.register.view")}</th>
                                <th scope="col" className="text-right font-medium px-3 py-2">{t("hub.data.register.rows")}</th>
                                <th scope="col" className="text-left font-medium px-3 py-2">SHA-256</th>
                            </tr>
                        </thead>
                        <tbody>
                            {items.map((entry) => (
                                <tr key={entry.id} className="border-t border-border">
                                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{date(entry.at)}</td>
                                    <td className="px-3 py-2 whitespace-nowrap text-foreground">{`${entry.capability} · ${entry.format.toUpperCase()}`}</td>
                                    <td className="px-3 py-2 text-foreground">{describe(entry)}</td>
                                    <td className="px-3 py-2 text-right tabular-nums text-foreground">{entry.rows}</td>
                                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground" title={entry.sha256}>{entry.sha256.slice(0, 12)}…</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {next ? (
                <Button variant="outline" size="sm" disabled={loading} onClick={() => void load(next)}>{t("hub.data.register.more")}</Button>
            ) : null}
        </section>
    );
}
