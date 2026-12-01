"use client";

/**
 * Project data panel (docs/specs/PROJECT_DATA_PANEL.md): every record a platform capability stored
 * for the project — leaderboards today, more capabilities later, with no change here. The owner
 * can browse, view one record as JSON, delete it, clear a group or a whole capability (typed
 * confirmation), and export JSON or CSV.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Check, Database, Download, Eye, Search, Trash2 } from "lucide-react";
import {
    PROJECT_DATA_EXPORT_MAX_RECORDS,
    type ProjectDataCapabilitySummaryDto,
    type ProjectDataRecordDto,
    type ProjectDataRecordPageDto,
    type ProjectDataSummaryDto,
} from "@andy-code-cat/contracts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { getToken } from "@/lib/token-store";
import { ApiError } from "@/lib/api/call";
import {
    clearProjectData,
    deleteProjectDataRecord,
    downloadProjectDataExport,
    getProjectDataSummary,
    listProjectDataRecords,
    type ProjectDataExportFormat,
} from "@/lib/api/projectData";
import { cellText, localDayRange, pageCount, previewOfData, prettyJson, tableColumns, visibleRange } from "./projectDataView";
import RecordsPanel from "./RecordsPanel";

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;
/** Records are edited, not only browsed: their tab shows the records editor (RecordsPanel). */
const RECORDS_CAPABILITY_ID = "records";

interface ProjectDataDialogProps {
    projectId: string;
    open: boolean;
    onClose: () => void;
}

interface ProjectDataPanelProps {
    projectId: string;
    /** False while the panel is hidden: nothing is fetched and the state is reset. */
    active: boolean;
    /** Only these capabilities, in this order; all of them when omitted. */
    capabilityIds?: readonly string[];
    /** Called after a delete or clear, so a parent can refresh its own counters. */
    onChanged?: () => void;
}

function errorText(error: unknown, fallback: string): string {
    if (error instanceof ApiError) return error.userMessage ?? error.message ?? fallback;
    return fallback;
}

/** Kept for callers that still want the data browser as a dialog of its own. */
export default function ProjectDataDialog({ projectId, open, onClose }: ProjectDataDialogProps) {
    const { t } = useTranslation();
    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="max-w-5xl w-[calc(100vw-2rem)] p-0 overflow-hidden">
                <div className="flex flex-col h-[85vh]">
                    <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
                        <DialogTitle className="flex items-center gap-2">
                            <Database className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
                            {t("projectData.title")}
                        </DialogTitle>
                        <DialogDescription>{t("projectData.description")}</DialogDescription>
                    </DialogHeader>
                    <ProjectDataPanel projectId={projectId} active={open} />
                    <DialogFooter className="px-6 py-3 border-t border-border shrink-0">
                        <Button variant="ghost" onClick={onClose}>{t("projectData.close")}</Button>
                    </DialogFooter>
                </div>
            </DialogContent>
        </Dialog>
    );
}

/**
 * The data browser itself, without a dialog around it: the Project Hub (docs/specs/PROJECT_HUB_SPEC.md)
 * embeds it in its DATI tab, one sub-tab per group of capabilities.
 */
export function ProjectDataPanel({ projectId, active: panelActive, capabilityIds, onChanged }: ProjectDataPanelProps) {
    const { t, i18n } = useTranslation();
    const open = panelActive;
    const token = useMemo(() => (open ? getToken() ?? "" : ""), [open]);

    const [summary, setSummary] = useState<ProjectDataSummaryDto | null>(null);
    const [summaryError, setSummaryError] = useState<string | null>(null);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [groupId, setGroupId] = useState("");
    const [searchInput, setSearchInput] = useState("");
    const [search, setSearch] = useState("");
    // Date range of the view (local days, inclusive); exports take the same view.
    const [fromDay, setFromDay] = useState("");
    const [toDay, setToDay] = useState("");
    const dayRange = useMemo(() => localDayRange(fromDay, toDay), [fromDay, toDay]);
    const [page, setPage] = useState(1);
    const [records, setRecords] = useState<ProjectDataRecordPageDto | null>(null);
    const [recordsLoading, setRecordsLoading] = useState(false);
    const [recordsError, setRecordsError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [viewing, setViewing] = useState<ProjectDataRecordDto | null>(null);
    const [deleting, setDeleting] = useState<ProjectDataRecordDto | null>(null);
    const [clearing, setClearing] = useState<{ groupId?: string } | null>(null);
    const [exporting, setExporting] = useState<ProjectDataExportFormat | null>(null);
    // `;` by default: what Excel expects in Italian (PROJECT_HUB_SPEC.md §3).
    const [csvSeparator, setCsvSeparator] = useState<"semicolon" | "comma">("semicolon");
    const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

    const formatDate = useCallback(
        (iso?: string) => (iso ? new Date(iso).toLocaleString(i18n.language || undefined) : "—"),
        [i18n.language],
    );

    const formatCount = useCallback((n: number) => n.toLocaleString(i18n.language || undefined), [i18n.language]);

    /** The capability's limits in plain words, e.g. "Each record is deleted after 365 days · up to 5,000 per group". */
    const describePolicy = useCallback((policy: ProjectDataCapabilitySummaryDto["policy"]): string => {
        const parts: string[] = [];
        if (policy.retentionDays) parts.push(t("projectData.policy.retention", { days: formatCount(policy.retentionDays) }));
        if (policy.atLimit === "keep_best" && policy.maxRecordsPerGroup) {
            parts.push(t("projectData.policy.keepBest", { n: formatCount(policy.maxRecordsPerGroup) }));
        } else if (policy.maxRecordsPerGroup) {
            parts.push(t("projectData.policy.perGroup", { n: formatCount(policy.maxRecordsPerGroup) }));
        }
        if (policy.maxRecordsPerProject) parts.push(t("projectData.policy.perProject", { n: formatCount(policy.maxRecordsPerProject) }));
        if (policy.maxRecordsPerSubject) parts.push(t("projectData.policy.perSubject", { n: formatCount(policy.maxRecordsPerSubject) }));
        if (policy.maxRecordBytes) parts.push(t("projectData.policy.recordBytes", { size: `${formatCount(Math.round(policy.maxRecordBytes / 1024))} KB` }));
        if (policy.maxBytesPerProject) {
            parts.push(t("projectData.policy.bytes", { size: `${formatCount(Math.round(policy.maxBytesPerProject / (1024 * 1024)))} MB` }));
        }
        return parts.length ? parts.join(" · ") : t("projectData.policy.none");
    }, [t, formatCount]);

    const capabilityKey = capabilityIds?.join(",") ?? "";
    const capabilities = useMemo(() => {
        const all = summary?.capabilities ?? [];
        if (!capabilityKey) return all;
        const wanted = capabilityKey.split(",");
        return wanted.map((id) => all.find((c) => c.id === id)).filter((c): c is ProjectDataCapabilitySummaryDto => Boolean(c));
    }, [summary, capabilityKey]);
    const active: ProjectDataCapabilitySummaryDto | undefined = capabilities.find((c) => c.id === activeId) ?? capabilities[0];
    const activeGroup = active?.groups.find((g) => g.id === groupId);
    const activeCapabilityId = active?.id;

    // ── Loading ────────────────────────────────────────────────────────────────────────────────
    const loadSummary = useCallback(async () => {
        if (!token) return;
        try {
            setSummaryError(null);
            const next = await getProjectDataSummary(token, projectId);
            setSummary(next);
            const wanted = capabilityKey ? capabilityKey.split(",") : null;
            const visible = wanted ? next.capabilities.filter((c) => wanted.includes(c.id)) : next.capabilities;
            setActiveId((current) => {
                if (current && visible.some((c) => c.id === current)) return current;
                return (visible.find((c) => c.records > 0) ?? visible[0])?.id ?? null;
            });
        } catch (error) {
            setSummaryError(errorText(error, t("projectData.loadError")));
        }
    }, [capabilityKey, projectId, t, token]);

    const loadRecords = useCallback(async () => {
        if (!token || !activeCapabilityId || activeCapabilityId === RECORDS_CAPABILITY_ID) return;
        setRecordsLoading(true);
        try {
            setRecordsError(null);
            setRecords(await listProjectDataRecords(token, projectId, activeCapabilityId, {
                groupId: groupId || undefined,
                search: search || undefined,
                ...dayRange,
                page,
                limit: PAGE_SIZE,
            }));
        } catch (error) {
            setRecordsError(errorText(error, t("projectData.loadError")));
        } finally {
            setRecordsLoading(false);
        }
    }, [activeCapabilityId, groupId, page, projectId, search, dayRange, t, token]);

    useEffect(() => {
        if (!open) {
            setSummary(null);
            setRecords(null);
            setNotice(null);
            setSearchInput("");
            setSearch("");
            setGroupId("");
            setPage(1);
            return;
        }
        void loadSummary();
    }, [open, loadSummary]);

    useEffect(() => {
        if (open) void loadRecords();
    }, [open, loadRecords]);

    useEffect(() => {
        const handle = setTimeout(() => {
            setSearch(searchInput.trim().slice(0, 100));
            setPage(1);
        }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(handle);
    }, [searchInput]);

    // ── Actions ────────────────────────────────────────────────────────────────────────────────
    function selectCapability(id: string) {
        setViewing(null);
        setActiveId(id);
        setGroupId("");
        setPage(1);
        setNotice(null);
    }

    function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
        const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
        let next: number | undefined;
        if (event.key in keys) next = (index + keys[event.key] + capabilities.length) % capabilities.length;
        if (event.key === "Home") next = 0;
        if (event.key === "End") next = capabilities.length - 1;
        if (next === undefined) return;
        event.preventDefault();
        const target = capabilities[next];
        selectCapability(target.id);
        tabRefs.current[target.id]?.focus();
    }

    async function refreshAfterChange(message: string) {
        setNotice(message);
        onChanged?.();
        await Promise.all([loadSummary(), loadRecords()]);
    }

    async function confirmDelete() {
        if (!deleting || !active) return;
        const record = deleting;
        setDeleting(null);
        try {
            await deleteProjectDataRecord(token, projectId, active.id, record.id);
            if (records && records.items.length === 1 && page > 1) setPage(page - 1);
            await refreshAfterChange(t("projectData.deleted"));
        } catch (error) {
            setNotice(errorText(error, t("projectData.actionError")));
        }
    }

    async function confirmClear(confirm: string) {
        if (!clearing || !active) return;
        const target = clearing;
        setClearing(null);
        try {
            const { removed } = await clearProjectData(token, projectId, active.id, { groupId: target.groupId, confirm });
            if (target.groupId) setGroupId("");
            setPage(1);
            await refreshAfterChange(t("projectData.cleared", { count: removed }));
        } catch (error) {
            setNotice(errorText(error, t("projectData.actionError")));
        }
    }

    async function runExport(format: ProjectDataExportFormat) {
        if (!active) return;
        setExporting(format);
        setNotice(null);
        try {
            await downloadProjectDataExport(projectId, active.id, { format, groupId: groupId || undefined, search: search || undefined, ...dayRange, separator: csvSeparator });
        } catch (error) {
            setNotice(errorText(error, t("projectData.exportError")));
        } finally {
            setExporting(null);
        }
    }

    // ── Render ─────────────────────────────────────────────────────────────────────────────────
    const total = records?.total ?? 0;
    const pages = pageCount(total, PAGE_SIZE);
    const range = visibleRange(page, PAGE_SIZE, total);
    const selectionCount = activeGroup ? activeGroup.records : active?.records ?? 0;
    const hasAnyRecord = (active?.records ?? 0) > 0;
    // Flat rows (forms): one column per field. Otherwise one "data" column with a preview.
    const columns = tableColumns(active?.groups ?? [], groupId, (records?.items ?? []).map((item) => item.row));
    const showGroupColumn = (!groupId && (active?.groups.length ?? 0) > 1) || columns.length === 0;
    const groupLabel = (id: string) => active?.groups.find((group) => group.id === id)?.label ?? id;

    return (
        <>
                <div className="flex-1 flex flex-col min-h-0">
                    {summaryError ? (
                        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
                            <p role="alert" className="text-sm text-destructive">{summaryError}</p>
                            <Button variant="outline" size="sm" onClick={() => void loadSummary()}>{t("projectData.retry")}</Button>
                        </div>
                    ) : !summary ? (
                        <div className="flex-1 flex items-center justify-center" aria-busy="true">
                            <p className="text-sm text-muted-foreground">{t("projectData.loading")}</p>
                        </div>
                    ) : capabilities.length === 0 || !active ? (
                        <EmptyState title={t("projectData.empty")} />
                    ) : (
                        <div className="flex-1 flex flex-col min-h-0">
                            {/* Capabilities */}
                            <div role="tablist" aria-label={t("projectData.tabsLabel")} className="flex gap-2 overflow-x-auto px-6 pt-4 shrink-0">
                                {capabilities.map((capability, index) => {
                                    const selected = capability.id === active.id;
                                    return (
                                        <button
                                            key={capability.id}
                                            ref={(node) => { tabRefs.current[capability.id] = node; }}
                                            type="button"
                                            role="tab"
                                            id={`project-data-tab-${capability.id}`}
                                            aria-selected={selected}
                                            aria-controls="project-data-panel"
                                            tabIndex={selected ? 0 : -1}
                                            onClick={() => selectCapability(capability.id)}
                                            onKeyDown={(event) => onTabKeyDown(event, index)}
                                            className={cn(
                                                "min-w-[11rem] rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                                selected ? "border-primary bg-primary/10 ring-1 ring-primary/50" : "border-border bg-card hover:bg-secondary hover:bg-card",
                                                capability.records === 0 && !selected && "opacity-70",
                                            )}
                                        >
                                            <span className="flex items-center justify-between gap-3">
                                                <span className="text-sm font-medium text-foreground">{t(`hub.capability.${capability.id}`, { defaultValue: capability.label })}</span>
                                                <span className={cn(
                                                    "min-w-[2rem] rounded-full px-2 py-0.5 text-center text-sm font-semibold tabular-nums",
                                                    capability.records > 0 ? "bg-primary text-white" : "bg-muted text-muted-foreground",
                                                )}>{capability.records}</span>
                                            </span>
                                            <span className="block text-xs text-muted-foreground mt-0.5">
                                                {capability.lastWriteAt
                                                    ? t("projectData.lastWrite", { date: formatDate(capability.lastWriteAt) })
                                                    : t("projectData.noWrites")}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>

                            <div
                                id="project-data-panel"
                                role="tabpanel"
                                aria-labelledby={`project-data-tab-${active.id}`}
                                className="flex-1 flex flex-col min-h-0 px-6 pb-4 pt-3 gap-3"
                            >
                                {active.id === RECORDS_CAPABILITY_ID ? (
                                    <RecordsPanel projectId={projectId} token={token} onChanged={() => { onChanged?.(); void loadSummary(); }} />
                                ) : (<>
                                {/* Toolbar */}
                                <div className="flex flex-wrap items-end gap-2 shrink-0">
                                    <div className="flex flex-col gap-1">
                                        <Label htmlFor="project-data-group" className="text-xs text-muted-foreground">{t("projectData.groupFilter")}</Label>
                                        <select
                                            id="project-data-group"
                                            value={groupId}
                                            onChange={(event) => { setGroupId(event.target.value); setPage(1); }}
                                            disabled={active.groups.length === 0}
                                            className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                                        >
                                            <option value="">{t("projectData.allGroups", { count: active.records })}</option>
                                            {active.groups.map((group) => (
                                                <option key={group.id} value={group.id}>{`${group.label} (${group.records})`}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="flex flex-col gap-1 flex-1 min-w-[12rem]">
                                        <Label htmlFor="project-data-search" className="text-xs text-muted-foreground">{t("projectData.search")}</Label>
                                        <div className="relative">
                                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
                                            <Input
                                                id="project-data-search"
                                                type="search"
                                                value={searchInput}
                                                maxLength={100}
                                                onChange={(event) => setSearchInput(event.target.value)}
                                                placeholder={t("projectData.searchPlaceholder")}
                                                className="pl-8"
                                                disabled={!hasAnyRecord}
                                            />
                                        </div>
                                    </div>
                                    <div className="flex flex-col gap-1">
                                        <Label htmlFor="project-data-from" className="text-xs text-muted-foreground">{t("projectData.from")}</Label>
                                        <Input id="project-data-from" type="date" value={fromDay} max={toDay || undefined} onChange={(event) => { setFromDay(event.target.value); setPage(1); }} className="h-9 w-[10.5rem]" disabled={!hasAnyRecord} />
                                    </div>
                                    <div className="flex flex-col gap-1">
                                        <Label htmlFor="project-data-to" className="text-xs text-muted-foreground">{t("projectData.to")}</Label>
                                        <Input id="project-data-to" type="date" value={toDay} min={fromDay || undefined} onChange={(event) => { setToDay(event.target.value); setPage(1); }} className="h-9 w-[10.5rem]" disabled={!hasAnyRecord} />
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <select
                                            aria-label={t("projectData.csvSeparator")}
                                            title={t("projectData.csvSeparator")}
                                            value={csvSeparator}
                                            onChange={(event) => setCsvSeparator(event.target.value as "semicolon" | "comma")}
                                            className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            <option value="semicolon">{t("projectData.csvSemicolon")}</option>
                                            <option value="comma">{t("projectData.csvComma")}</option>
                                        </select>
                                        <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled={!hasAnyRecord || exporting !== null} onClick={() => void runExport("csv")}>
                                            <Download className="w-4 h-4" aria-hidden="true" />
                                            {exporting === "csv" ? t("projectData.exporting") : t("projectData.exportCsv")}
                                        </Button>
                                        <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled={!hasAnyRecord || exporting !== null} onClick={() => void runExport("json")}>
                                            <Download className="w-4 h-4" aria-hidden="true" />
                                            {exporting === "json" ? t("projectData.exporting") : t("projectData.exportJson")}
                                        </Button>
                                        {activeGroup ? (
                                            <Button variant="outline" size="sm" className="h-9 gap-1.5 text-destructive" onClick={() => setClearing({ groupId: activeGroup.id })}>
                                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                {t("projectData.clearGroup")}
                                            </Button>
                                        ) : null}
                                        <Button variant="destructive" size="sm" className="h-9 gap-1.5" disabled={!hasAnyRecord} onClick={() => setClearing({})}>
                                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                                            {t("projectData.clearAll")}
                                        </Button>
                                    </div>
                                </div>

                                <p className="text-xs text-muted-foreground shrink-0">
                                    <span className="font-medium text-foreground">{t("projectData.policy.label")}:</span> {describePolicy(active.policy)}
                                </p>

                                <div aria-live="polite" className="min-h-[1.25rem] text-xs text-muted-foreground shrink-0">
                                    {notice ?? (hasAnyRecord && selectionCount > PROJECT_DATA_EXPORT_MAX_RECORDS
                                        ? t("projectData.exportLimit", { max: PROJECT_DATA_EXPORT_MAX_RECORDS })
                                        : null)}
                                </div>

                                {hasAnyRecord ? (
                                    <div className="flex flex-wrap items-center gap-2 shrink-0 text-sm">
                                        <span className="rounded-full bg-primary px-2.5 py-0.5 text-sm font-semibold tabular-nums text-white">{total.toLocaleString(i18n.language || undefined)}</span>
                                        <span className="text-foreground font-medium">{t("projectData.rowsInView", { count: total })}</span>
                                        {active.lastWriteAt ? <span className="text-muted-foreground">· {t("projectData.lastWrite", { date: formatDate(active.lastWriteAt) })}</span> : null}
                                    </div>
                                ) : null}

                                {/* Records, with the selected one's detail beside the table (no popup) */}
                                <div className="flex-1 min-h-[22rem] flex gap-3">
                                <div className="flex-1 min-w-0 min-h-0 overflow-auto rounded-xl border border-border bg-card/60 shadow-sm" aria-busy={recordsLoading}>
                                    {recordsError ? (
                                        <p role="alert" className="p-6 text-sm text-destructive text-center">{recordsError}</p>
                                    ) : !hasAnyRecord ? (
                                        <EmptyState title={t("projectData.empty")} />
                                    ) : records && records.items.length === 0 && !recordsLoading ? (
                                        <EmptyState title={t("projectData.noMatches")} />
                                    ) : (
                                        <table className="w-full text-sm border-collapse">
                                            <caption className="sr-only">{t("projectData.tableCaption", { label: active.label })}</caption>
                                            <thead className="sticky top-0 z-10 bg-[#24284a] text-foreground text-xs uppercase tracking-wide shadow-[inset_0_-1px_0_rgba(99,102,241,0.45)]">
                                                <tr>
                                                    <th scope="col" className="text-left font-semibold px-3 py-2.5 whitespace-nowrap border-r border-border/60">{t("projectData.columns.createdAt")}</th>
                                                    {showGroupColumn ? <th scope="col" className="text-left font-semibold px-3 py-2.5 border-r border-border/60">{t("projectData.columns.group")}</th> : null}
                                                    {columns.length > 0
                                                        ? columns.map((column) => (
                                                            <th key={column.key} scope="col" className="text-left font-semibold px-3 py-2.5 whitespace-nowrap border-r border-border/60" title={column.key}>{column.label}</th>
                                                        ))
                                                        : <th scope="col" className="text-left font-semibold px-3 py-2.5 w-full border-r border-border/60">{t("projectData.columns.data")}</th>}
                                                    <th scope="col" className="text-right font-semibold px-3 py-2.5"><span className="sr-only">{t("projectData.columns.actions")}</span></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {(records?.items ?? []).map((record) => (
                                                    <tr
                                                        key={record.id}
                                                        aria-selected={viewing?.id === record.id}
                                                        className={cn(
                                                            "border-t border-border/70 cursor-pointer even:bg-muted/30 hover:bg-primary/10 transition-colors",
                                                            viewing?.id === record.id && "bg-primary/15 even:bg-primary/15 shadow-[inset_3px_0_0_#6366f1]",
                                                        )}
                                                        onClick={() => setViewing(record)}
                                                    >
                                                        <td className="px-3 py-2 whitespace-nowrap text-muted-foreground tabular-nums border-r border-border/40">{formatDate(record.createdAt)}</td>
                                                        {showGroupColumn ? <td className="px-3 py-2 whitespace-nowrap border-r border-border/40"><Badge variant="outline">{groupLabel(record.groupId)}</Badge></td> : null}
                                                        {columns.length > 0
                                                            ? columns.map((column) => {
                                                                const text = cellText(record.row?.[column.key]);
                                                                return <td key={column.key} className={cn("px-3 py-2 max-w-[18rem] truncate border-r border-border/40", text === "—" ? "text-muted-foreground/60" : "text-foreground")} title={text}>{text}</td>;
                                                            })
                                                            : <td className="px-3 py-2 max-w-0 truncate text-foreground border-r border-border/40" title={previewOfData(record.data, 1000)}>{previewOfData(record.data)}</td>}
                                                        <td className="px-3 py-1 whitespace-nowrap text-right" onClick={(event) => event.stopPropagation()}>
                                                            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("projectData.view")} title={t("projectData.view")} onClick={() => setViewing(record)}>
                                                                <Eye className="w-4 h-4" aria-hidden="true" />
                                                            </Button>
                                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={t("projectData.delete")} title={t("projectData.delete")} onClick={() => setDeleting(record)}>
                                                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                            </Button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>

                                {viewing ? (
                                    <RecordDetail
                                        record={viewing}
                                        columns={columns}
                                        groupLabel={groupLabel(viewing.groupId)}
                                        formatDate={formatDate}
                                        onClose={() => setViewing(null)}
                                    />
                                ) : null}
                                </div>

                                {/* Pagination */}
                                {hasAnyRecord && total > 0 ? (
                                    <nav aria-label={t("projectData.pagination")} className="flex items-center justify-between gap-2 shrink-0 text-xs text-muted-foreground">
                                        <span>{t("projectData.showing", { from: range.from, to: range.to, total })}</span>
                                        <span className="flex items-center gap-2">
                                            <Button variant="outline" size="sm" disabled={page <= 1 || recordsLoading} onClick={() => setPage(page - 1)}>{t("projectData.pagePrev")}</Button>
                                            <span>{t("projectData.pageOf", { page, pages })}</span>
                                            <Button variant="outline" size="sm" disabled={page >= pages || recordsLoading} onClick={() => setPage(page + 1)}>{t("projectData.pageNext")}</Button>
                                        </span>
                                    </nav>
                                ) : null}
                                </>)}
                            </div>
                        </div>
                    )}
                </div>

            <Dialog open={deleting !== null} onOpenChange={(value) => !value && setDeleting(null)}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{t("projectData.deleteTitle")}</DialogTitle>
                        <DialogDescription>{t("projectData.deleteBody")}</DialogDescription>
                    </DialogHeader>
                    {deleting ? <p className="text-sm text-foreground break-words">{previewOfData(deleting.data, 200)}</p> : null}
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setDeleting(null)}>{t("projectData.cancel")}</Button>
                        <Button variant="destructive" onClick={() => void confirmDelete()}>{t("projectData.deleteConfirm")}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {active ? (
                <ClearDialog
                    target={clearing}
                    capability={active}
                    onCancel={() => setClearing(null)}
                    onConfirm={(confirm) => void confirmClear(confirm)}
                />
            ) : null}
        </>
    );
}

function EmptyState({ title }: { title: string }) {
    return (
        <div className="m-4 min-h-[12rem] rounded-xl border-2 border-dashed border-border flex flex-col items-center justify-center gap-3 p-8 text-center">
            <Database className="w-10 h-10 text-muted-foreground/50" aria-hidden="true" />
            <p className="text-base font-medium text-muted-foreground max-w-md">{title}</p>
        </div>
    );
}

function CopyButton({ text, label }: { text: string; label: string }) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    async function copy() {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2_000);
        } catch {
            setCopied(false);
        }
    }
    return (
        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={copied ? t("projectData.copied") : label} title={copied ? t("projectData.copied") : label} onClick={() => void copy()}>
            {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
        </Button>
    );
}

/** The selected record beside the table: one line per value with a copy button, then the raw JSON. */
function RecordDetail({ record, columns, groupLabel, formatDate, onClose }: {
    record: ProjectDataRecordDto;
    columns: ReadonlyArray<{ key: string; label: string }>;
    groupLabel: string;
    formatDate: (iso?: string) => string;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const entries = record.row
        ? columns.map((column) => ({ key: column.key, label: column.label, value: record.row?.[column.key] }))
        : Object.entries(record.data).map(([key, value]) => ({ key, label: key, value }));
    const json = prettyJson(record);
    return (
        <aside aria-label={t("projectData.recordTitle")} className="w-[22rem] shrink-0 min-h-0 overflow-auto rounded-md border border-border bg-card p-3 space-y-3">
            <div className="flex items-start justify-between gap-2">
                <div>
                    <p className="text-sm font-semibold text-foreground">{t("projectData.recordTitle")}</p>
                    <p className="text-xs text-muted-foreground">{t("projectData.recordMeta", { group: groupLabel, date: formatDate(record.createdAt) })}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={onClose}>{t("projectData.close")}</Button>
            </div>
            <dl className="space-y-2">
                {entries.map((entry) => {
                    const text = entry.value === undefined || entry.value === null ? "" : typeof entry.value === "string" ? entry.value : JSON.stringify(entry.value);
                    return (
                        <div key={entry.key} className="rounded border border-border px-2 py-1.5">
                            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground" title={entry.key}>{entry.label}</dt>
                            <dd className="flex items-start gap-1">
                                <span className="flex-1 min-w-0 text-sm text-foreground whitespace-pre-wrap break-words">{text || "—"}</span>
                                {text ? <CopyButton text={text} label={t("projectData.copyValue", { label: entry.label })} /> : null}
                            </dd>
                        </div>
                    );
                })}
            </dl>
            <details>
                <summary className="cursor-pointer text-xs text-muted-foreground">{t("projectData.recordJson")}</summary>
                <div className="mt-2 flex justify-end"><CopyButton text={json} label={t("projectData.copy")} /></div>
                <pre tabIndex={0} className="max-h-64 overflow-auto rounded-md border border-border bg-muted p-2 text-xs text-foreground whitespace-pre-wrap break-words font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{json}</pre>
            </details>
        </aside>
    );
}

function ClearDialog({
    target,
    capability,
    onCancel,
    onConfirm,
}: {
    target: { groupId?: string } | null;
    capability: ProjectDataCapabilitySummaryDto;
    onCancel: () => void;
    onConfirm: (confirm: string) => void;
}) {
    const { t } = useTranslation();
    const [typed, setTyped] = useState("");
    const group = target?.groupId ? capability.groups.find((g) => g.id === target.groupId) : undefined;
    const count = target?.groupId ? group?.records ?? 0 : capability.records;
    const matches = typed.trim() === capability.id;

    useEffect(() => setTyped(""), [target]);

    return (
        <Dialog open={target !== null} onOpenChange={(value) => !value && onCancel()}>
            <DialogContent className="max-w-md">
                <form
                    className="grid gap-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (matches) onConfirm(typed.trim());
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>
                            {target?.groupId
                                ? t("projectData.clearGroupTitle", { group: group?.label ?? target.groupId })
                                : t("projectData.clearAllTitle", { label: capability.label })}
                        </DialogTitle>
                        <DialogDescription>{t("projectData.clearBody", { count })}</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-1.5">
                        <Label htmlFor="project-data-clear-confirm">
                            {t("projectData.clearTypeToConfirm", { id: capability.id })}
                        </Label>
                        <Input
                            id="project-data-clear-confirm"
                            value={typed}
                            onChange={(event) => setTyped(event.target.value)}
                            autoComplete="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            placeholder={capability.id}
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onCancel}>{t("projectData.cancel")}</Button>
                        <Button type="submit" variant="destructive" disabled={!matches}>{t("projectData.clearConfirm")}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
