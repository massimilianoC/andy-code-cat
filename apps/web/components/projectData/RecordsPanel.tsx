"use client";

/**
 * Records editor of the project data panel (PROJECT_DATA_STORE.md phase D3a): the owner's content
 * collections — from a blueprint or defined by hand — and their records, created, edited and
 * deleted with a form built from the collection's fields. Owner only: nothing here is public yet.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Pencil, Plus, Search, Trash2 } from "lucide-react";
import {
    RECORD_BLUEPRINTS,
    RECORD_BLUEPRINT_IDS,
    RECORD_FIELD_TYPES,
    recordCollectionDefinitionSchema,
    validateRecordData,
    type ProjectRecordDto,
    type ProjectRecordPageDto,
    type ProjectRecordsOverviewDto,
    type RecordBlueprintId,
    type RecordCollectionDefinition,
    type RecordCollectionDefinitionInput,
    type RecordCollectionDto,
    type RecordFieldInput,
    type RecordFieldType,
    type RecordStatus,
} from "@andy-code-cat/contracts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHubDirty, useHubGuardedClose } from "@/components/hub-v2/hubDirty";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ApiError } from "@/lib/api/call";
import { listProjectAssets, type ProjectAssetDto } from "@/lib/api/assets";
import { downloadProjectDataExport, type ProjectDataExportFormat } from "@/lib/api/projectData";
import {
    createProjectRecord,
    createRecordCollections,
    deleteProjectRecord,
    deleteRecordCollection,
    getProjectRecordsOverview,
    listProjectRecords,
    updateProjectRecord,
    updateRecordCollection,
} from "@/lib/api/projectRecords";
import { pageCount, visibleRange } from "./projectDataView";
import { collectionIdFromLabel, dataOfFormValues, fieldKeyFromLabel, formatBytes, formValuesOf, nearLimits, recordTitle, type RecordFormValues } from "./recordsView";

const PAGE_SIZE = 25;
const REF_OPTIONS_LIMIT = 500;
const SEARCH_DEBOUNCE_MS = 300;
const selectClass = "h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

type FieldIssues = Record<string, string>;

interface RecordsPanelProps {
    projectId: string;
    token: string;
    /** Called after a change, so the data panel refreshes its counts. */
    onChanged: () => void;
}

function useErrorText() {
    const { t } = useTranslation();
    return useCallback((error: unknown): string => {
        if (error instanceof ApiError && error.code) {
            const key = `projectRecords.errors.${error.code}`;
            const translated = t(key);
            if (translated !== key) return translated;
        }
        if (error instanceof ApiError) return error.userMessage ?? error.message;
        return t("projectData.actionError");
    }, [t]);
}

function issuesOf(error: unknown): Array<{ field: string; code: string }> {
    if (!(error instanceof ApiError)) return [];
    const details = error.details as { issues?: Array<{ field: string; code: string }>; field?: string } | undefined;
    if (Array.isArray(details?.issues)) return details!.issues;
    if (error.code === "PROJECT_RECORD_DUPLICATE" && typeof details?.field === "string") return [{ field: details.field, code: "duplicate" }];
    return [];
}

export default function RecordsPanel({ projectId, token, onChanged }: RecordsPanelProps) {
    const { t, i18n } = useTranslation();
    const errorText = useErrorText();
    const [overview, setOverview] = useState<ProjectRecordsOverviewDto | null>(null);
    const [overviewError, setOverviewError] = useState<string | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [records, setRecords] = useState<ProjectRecordPageDto | null>(null);
    const [recordsLoading, setRecordsLoading] = useState(false);
    const [searchInput, setSearchInput] = useState("");
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState<RecordStatus | "">("");
    const [page, setPage] = useState(1);
    const [notice, setNotice] = useState<string | null>(null);
    const [editing, setEditing] = useState<ProjectRecordDto | "new" | null>(null);
    const [collectionDialog, setCollectionDialog] = useState<{ mode: "create" } | { mode: "edit"; collection: RecordCollectionDto } | null>(null);
    const [deletingRecord, setDeletingRecord] = useState<ProjectRecordDto | null>(null);
    const [deletingCollection, setDeletingCollection] = useState<RecordCollectionDto | null>(null);
    const [exporting, setExporting] = useState<ProjectDataExportFormat | null>(null);

    const formatDate = useCallback((iso?: string) => (iso ? new Date(iso).toLocaleString(i18n.language || undefined) : "—"), [i18n.language]);
    const collections = overview?.collections ?? [];
    const selected = collections.find((collection) => collection.definition.id === selectedId) ?? collections[0];
    const definition = selected?.definition;

    const loadOverview = useCallback(async () => {
        try {
            setOverviewError(null);
            const next = await getProjectRecordsOverview(token, projectId);
            setOverview(next);
            setSelectedId((current) => (current && next.collections.some((c) => c.definition.id === current) ? current : next.collections[0]?.definition.id ?? null));
        } catch (error) {
            setOverviewError(errorText(error));
        }
    }, [errorText, projectId, token]);

    const loadRecords = useCallback(async () => {
        if (!definition) {
            setRecords(null);
            return;
        }
        setRecordsLoading(true);
        try {
            setRecords(await listProjectRecords(token, projectId, definition.id, { page, limit: PAGE_SIZE, search: search || undefined, status: status || undefined }));
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setRecordsLoading(false);
        }
    }, [definition, errorText, page, projectId, search, status, token]);

    useEffect(() => { void loadOverview(); }, [loadOverview]);
    useEffect(() => { void loadRecords(); }, [loadRecords]);
    useEffect(() => {
        const handle = setTimeout(() => { setSearch(searchInput.trim().slice(0, 100)); setPage(1); }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(handle);
    }, [searchInput]);

    async function afterChange(message: string) {
        setNotice(message);
        await Promise.all([loadOverview(), loadRecords()]);
        onChanged();
    }

    function selectCollection(id: string) {
        setSelectedId(id);
        setPage(1);
        setStatus("");
        setSearchInput("");
        setNotice(null);
    }

    async function confirmDeleteRecord() {
        if (!deletingRecord || !definition) return;
        const record = deletingRecord;
        setDeletingRecord(null);
        try {
            await deleteProjectRecord(token, projectId, definition.id, record.id);
            if (records && records.items.length === 1 && page > 1) setPage(page - 1);
            await afterChange(t("projectData.deleted"));
        } catch (error) {
            setNotice(errorText(error));
        }
    }

    async function confirmDeleteCollection(confirm: string) {
        if (!deletingCollection) return;
        const target = deletingCollection;
        setDeletingCollection(null);
        try {
            const { removed } = await deleteRecordCollection(token, projectId, target.definition.id, confirm);
            setSelectedId(null);
            await afterChange(t("projectRecords.collectionDeleted", { label: target.definition.label, count: removed }));
        } catch (error) {
            setNotice(errorText(error));
        }
    }

    async function runExport(format: ProjectDataExportFormat) {
        if (!definition) return;
        setExporting(format);
        try {
            await downloadProjectDataExport(projectId, "records", { format, groupId: definition.id });
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setExporting(null);
        }
    }

    if (overviewError) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
                <p role="alert" className="text-sm text-destructive">{overviewError}</p>
                <Button variant="outline" size="sm" onClick={() => void loadOverview()}>{t("projectData.retry")}</Button>
            </div>
        );
    }
    if (!overview) {
        return <p className="p-6 text-sm text-muted-foreground" aria-busy="true">{t("projectData.loading")}</p>;
    }

    const near = nearLimits(overview);
    const total = records?.total ?? 0;
    const pages = pageCount(total, PAGE_SIZE);
    const range = visibleRange(page, PAGE_SIZE, total);

    return (
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[14rem_1fr] gap-4">
            {/* Collections */}
            <nav aria-label={t("projectRecords.collections")} className="flex flex-col gap-2 min-h-0">
                <Button size="sm" className="gap-1.5" onClick={() => setCollectionDialog({ mode: "create" })}>
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    {t("projectRecords.newCollection")}
                </Button>
                <ul className="flex md:flex-col gap-1 overflow-auto">
                    {collections.map((collection) => {
                        const isSelected = collection.definition.id === selected?.definition.id;
                        return (
                            <li key={collection.definition.id}>
                                <button
                                    type="button"
                                    aria-current={isSelected ? "true" : undefined}
                                    onClick={() => selectCollection(collection.definition.id)}
                                    className={cn(
                                        "w-full min-w-[10rem] rounded-md border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        isSelected ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-secondary",
                                    )}
                                >
                                    <span className="flex items-center justify-between gap-2">
                                        <span className="font-medium text-foreground truncate">{collection.definition.label}</span>
                                        <Badge variant={collection.records > 0 ? "accent" : "outline"}>{collection.records}</Badge>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
                <div className="text-xs text-muted-foreground mt-auto space-y-0.5">
                    <p>{t("projectRecords.usage.records", { n: overview.usage.records.toLocaleString(i18n.language), max: overview.limits.recordsPerProject.toLocaleString(i18n.language) })}</p>
                    <p>{t("projectRecords.usage.bytes", { size: formatBytes(overview.usage.bytes, i18n.language), max: formatBytes(overview.limits.bytesPerProject, i18n.language) })}</p>
                    <p>{t("projectRecords.usage.collections", { n: overview.usage.collections, max: overview.limits.collectionsPerProject })}</p>
                    {near.length > 0 ? <p role="status" className="text-destructive">{t("projectRecords.usage.near")}</p> : null}
                </div>
            </nav>

            {/* Records of the selected collection */}
            <section aria-label={definition?.label ?? t("projectRecords.collections")} className="flex flex-col gap-3 min-h-0">
                {!selected || !definition ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-2 p-8 text-center">
                        <p className="text-sm text-foreground">{t("projectRecords.emptyTitle")}</p>
                        <p className="text-sm text-muted-foreground max-w-md">{t("projectRecords.emptyBody")}</p>
                    </div>
                ) : (
                    <>
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold text-foreground mr-auto">
                                {definition.label}
                                <span className="ml-2 text-xs font-normal text-muted-foreground">
                                    {t(`projectRecords.kind.${definition.kind}`)} · v{selected.schemaVersion}
                                </span>
                            </h3>
                            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setCollectionDialog({ mode: "edit", collection: selected })}>
                                <Pencil className="w-4 h-4" aria-hidden="true" />
                                {t("projectRecords.editCollection")}
                            </Button>
                            <Button variant="outline" size="sm" className="gap-1.5 text-destructive" onClick={() => setDeletingCollection(selected)}>
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                {t("projectRecords.deleteCollection")}
                            </Button>
                        </div>

                        <div className="flex flex-wrap items-end gap-2">
                            <div className="flex flex-col gap-1 flex-1 min-w-[10rem]">
                                <Label htmlFor="records-search" className="text-xs text-muted-foreground">{t("projectData.search")}</Label>
                                <div className="relative">
                                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
                                    <Input id="records-search" type="search" value={searchInput} maxLength={100} onChange={(e) => setSearchInput(e.target.value)} className="pl-8" />
                                </div>
                            </div>
                            {definition.kind === "content" ? (
                                <div className="flex flex-col gap-1">
                                    <Label htmlFor="records-status" className="text-xs text-muted-foreground">{t("projectRecords.status.label")}</Label>
                                    <select id="records-status" className={selectClass} value={status} onChange={(e) => { setStatus(e.target.value as RecordStatus | ""); setPage(1); }}>
                                        <option value="">{t("projectRecords.status.all")}</option>
                                        <option value="draft">{t("projectRecords.status.draft")}</option>
                                        <option value="published">{t("projectRecords.status.published")}</option>
                                    </select>
                                </div>
                            ) : null}
                            <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled={selected.records === 0 || exporting !== null} onClick={() => void runExport("csv")}>
                                <Download className="w-4 h-4" aria-hidden="true" />
                                {exporting === "csv" ? t("projectData.exporting") : t("projectData.exportCsv")}
                            </Button>
                            <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled={selected.records === 0 || exporting !== null} onClick={() => void runExport("json")}>
                                <Download className="w-4 h-4" aria-hidden="true" />
                                {exporting === "json" ? t("projectData.exporting") : t("projectData.exportJson")}
                            </Button>
                            <Button size="sm" className="h-9 gap-1.5" onClick={() => setEditing("new")}>
                                <Plus className="w-4 h-4" aria-hidden="true" />
                                {t("projectRecords.newRecord")}
                            </Button>
                        </div>

                        <div aria-live="polite" className="min-h-[1.25rem] text-xs text-muted-foreground">{notice}</div>

                        <div className="flex-1 min-h-0 overflow-auto rounded-md border border-border" aria-busy={recordsLoading}>
                            {records && records.items.length === 0 && !recordsLoading ? (
                                <p className="p-6 text-sm text-muted-foreground text-center">
                                    {selected.records === 0 ? t("projectRecords.noRecords") : t("projectData.noMatches")}
                                </p>
                            ) : (
                                <table className="w-full text-sm">
                                    <caption className="sr-only">{definition.label}</caption>
                                    <thead className="sticky top-0 bg-muted text-muted-foreground text-xs">
                                        <tr>
                                            <th scope="col" className="text-left font-medium px-3 py-2 w-full">{t("projectRecords.columns.title")}</th>
                                            {definition.kind === "content" ? <th scope="col" className="text-left font-medium px-3 py-2">{t("projectRecords.status.label")}</th> : null}
                                            <th scope="col" className="text-left font-medium px-3 py-2 whitespace-nowrap">{t("projectRecords.columns.updatedAt")}</th>
                                            <th scope="col" className="px-3 py-2"><span className="sr-only">{t("projectData.columns.actions")}</span></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {(records?.items ?? []).map((record) => (
                                            <tr key={record.id} className="border-t border-border hover:bg-secondary/60">
                                                <td className="px-3 py-2 max-w-0 truncate">
                                                    <button type="button" className="text-left text-foreground hover:underline" onClick={() => setEditing(record)}>
                                                        {recordTitle(definition, record)}
                                                    </button>
                                                    {/* The key a site links with (D3b): fixed once the record exists. */}
                                                    <span className="block text-xs text-muted-foreground font-mono truncate" title={record.key}>{record.key}</span>
                                                </td>
                                                {definition.kind === "content" ? (
                                                    <td className="px-3 py-2 whitespace-nowrap">
                                                        <Badge variant={record.status === "published" ? "success" : "outline"}>{t(`projectRecords.status.${record.status ?? "draft"}`)}</Badge>
                                                    </td>
                                                ) : null}
                                                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{formatDate(record.updatedAt)}</td>
                                                <td className="px-3 py-1 whitespace-nowrap text-right">
                                                    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("projectRecords.editRecord")} title={t("projectRecords.editRecord")} onClick={() => setEditing(record)}>
                                                        <Pencil className="w-4 h-4" aria-hidden="true" />
                                                    </Button>
                                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={t("projectData.delete")} title={t("projectData.delete")} onClick={() => setDeletingRecord(record)}>
                                                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                    </Button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        {total > 0 ? (
                            <nav aria-label={t("projectData.pagination")} className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                <span>{t("projectData.showing", { from: range.from, to: range.to, total })}</span>
                                <span className="flex items-center gap-2">
                                    <Button variant="outline" size="sm" disabled={page <= 1 || recordsLoading} onClick={() => setPage(page - 1)}>{t("projectData.pagePrev")}</Button>
                                    <span>{t("projectData.pageOf", { page, pages })}</span>
                                    <Button variant="outline" size="sm" disabled={page >= pages || recordsLoading} onClick={() => setPage(page + 1)}>{t("projectData.pageNext")}</Button>
                                </span>
                            </nav>
                        ) : null}
                    </>
                )}
            </section>

            {definition && editing ? (
                <RecordEditorDialog
                    projectId={projectId}
                    token={token}
                    collection={selected!}
                    collections={collections}
                    record={editing === "new" ? null : editing}
                    onClose={() => setEditing(null)}
                    onSaved={async (message) => { setEditing(null); await afterChange(message); }}
                />
            ) : null}

            {collectionDialog ? (
                <CollectionDialog
                    projectId={projectId}
                    token={token}
                    collections={collections}
                    editing={collectionDialog.mode === "edit" ? collectionDialog.collection : null}
                    onClose={() => setCollectionDialog(null)}
                    onSaved={async (message, focusId) => {
                        setCollectionDialog(null);
                        if (focusId) setSelectedId(focusId);
                        await afterChange(message);
                    }}
                />
            ) : null}

            <Dialog open={deletingRecord !== null} onOpenChange={(value) => !value && setDeletingRecord(null)}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{t("projectData.deleteTitle")}</DialogTitle>
                        <DialogDescription>{t("projectData.deleteBody")}</DialogDescription>
                    </DialogHeader>
                    {deletingRecord && definition ? <p className="text-sm text-foreground break-words">{recordTitle(definition, deletingRecord)}</p> : null}
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setDeletingRecord(null)}>{t("projectData.cancel")}</Button>
                        <Button variant="destructive" onClick={() => void confirmDeleteRecord()}>{t("projectData.deleteConfirm")}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <DeleteCollectionDialog target={deletingCollection} onCancel={() => setDeletingCollection(null)} onConfirm={(confirm) => void confirmDeleteCollection(confirm)} />
        </div>
    );
}

// ── Record editor ────────────────────────────────────────────────────────────────────────────────

function RecordEditorDialog({
    projectId,
    token,
    collection,
    collections,
    record,
    onClose,
    onSaved,
}: {
    projectId: string;
    token: string;
    collection: RecordCollectionDto;
    collections: RecordCollectionDto[];
    record: ProjectRecordDto | null;
    onClose: () => void;
    onSaved: (message: string) => Promise<void>;
}) {
    const { t } = useTranslation();
    const errorText = useErrorText();
    const definition = collection.definition;
    const [values, setValues] = useState<RecordFormValues>(() => formValuesOf(definition, record ?? undefined));
    const [status, setStatus] = useState<RecordStatus>(record?.status ?? "draft");
    // Inside the new Project Hub, a dismiss (Esc, outside click) with edits asks first.
    const [initial] = useState(() => JSON.stringify([values, status]));
    useHubDirty(JSON.stringify([values, status]) !== initial);
    const dismiss = useHubGuardedClose(onClose);
    const [issues, setIssues] = useState<FieldIssues>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [refOptions, setRefOptions] = useState<Record<string, Array<{ id: string; title: string }>>>({});
    const [images, setImages] = useState<ProjectAssetDto[] | null>(null);

    const refCollections = useMemo(
        () => [...new Set(definition.fields.filter((field) => field.type === "ref").map((field) => field.refCollection!))],
        [definition],
    );
    const hasImage = definition.fields.some((field) => field.type === "image");

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const entries = await Promise.all(refCollections.map(async (collectionId) => {
                const target = collections.find((c) => c.definition.id === collectionId);
                if (!target) return [collectionId, []] as const;
                const page = await listProjectRecords(token, projectId, collectionId, { limit: REF_OPTIONS_LIMIT });
                return [collectionId, page.items.map((item) => ({ id: item.id, title: recordTitle(target.definition, item) }))] as const;
            }));
            if (!cancelled) setRefOptions(Object.fromEntries(entries));
        })().catch((error: unknown) => { if (!cancelled) setFormError(errorText(error)); });
        if (hasImage) {
            listProjectAssets(token, projectId)
                .then((result) => { if (!cancelled) setImages(result.assets.filter((asset) => asset.mimeType.startsWith("image/"))); })
                .catch((error: unknown) => {
                    if (cancelled) return;
                    setImages([]);
                    setFormError(errorText(error));
                });
        }
        return () => { cancelled = true; };
    }, [collections, errorText, hasImage, projectId, refCollections, token]);

    function issueText(code: string): string {
        return t(`projectRecords.issues.${code}`, { defaultValue: t("projectRecords.issues.invalid_format") });
    }

    async function save(event: React.FormEvent) {
        event.preventDefault();
        const data = dataOfFormValues(definition, values);
        const validation = validateRecordData(definition, data);
        if ("issues" in validation) {
            setIssues(Object.fromEntries(validation.issues.map((issue) => [issue.field, issueText(issue.code)])));
            setFormError(t("projectRecords.fixFields"));
            return;
        }
        setIssues({});
        setFormError(null);
        setSaving(true);
        try {
            const statusPart = definition.kind === "content" ? { status } : {};
            if (record) {
                await updateProjectRecord(token, projectId, definition.id, record.id, { data, ...statusPart, revision: record.revision });
            } else {
                await createProjectRecord(token, projectId, definition.id, { data, ...statusPart });
            }
            await onSaved(t(record ? "projectRecords.recordSaved" : "projectRecords.recordCreated"));
        } catch (error) {
            const fieldIssues = issuesOf(error);
            if (fieldIssues.length > 0) setIssues(Object.fromEntries(fieldIssues.map((issue) => [issue.field, issueText(issue.code)])));
            setFormError(errorText(error));
        } finally {
            setSaving(false);
        }
    }

    const set = (key: string, value: string | boolean) => setValues((current) => ({ ...current, [key]: value }));

    return (
        <Dialog open onOpenChange={(open) => !open && dismiss()}>
            <DialogContent className="max-w-2xl w-[calc(100vw-2rem)]">
                <form className="grid gap-4" onSubmit={(event) => void save(event)} noValidate>
                    <DialogHeader>
                        <DialogTitle>{record ? t("projectRecords.editRecordTitle", { label: definition.label }) : t("projectRecords.newRecordTitle", { label: definition.label })}</DialogTitle>
                        <DialogDescription>{t("projectRecords.editorHint")}</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-3 max-h-[60vh] overflow-auto pr-1">
                        {definition.fields.map((field) => {
                            const id = `record-field-${field.key}`;
                            const error = issues[field.key];
                            const describedBy = error ? `${id}-error` : undefined;
                            const value = values[field.key];
                            const common = { id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy };
                            let control: React.ReactNode;
                            switch (field.type) {
                                case "longtext":
                                    control = <textarea {...common} rows={5} value={String(value ?? "")} maxLength={field.maxLength} onChange={(e) => set(field.key, e.target.value)} className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />;
                                    break;
                                case "boolean":
                                    control = <input {...common} type="checkbox" checked={value === true} onChange={(e) => set(field.key, e.target.checked)} className="h-4 w-4" />;
                                    break;
                                case "enum":
                                    control = (
                                        <select {...common} className={selectClass} value={String(value ?? "")} onChange={(e) => set(field.key, e.target.value)}>
                                            <option value="">—</option>
                                            {field.options!.map((option) => <option key={option} value={option}>{option}</option>)}
                                        </select>
                                    );
                                    break;
                                case "ref":
                                    control = (
                                        <select {...common} className={selectClass} value={String(value ?? "")} onChange={(e) => set(field.key, e.target.value)}>
                                            <option value="">—</option>
                                            {(refOptions[field.refCollection!] ?? []).map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}
                                        </select>
                                    );
                                    break;
                                case "image":
                                    control = (
                                        <select {...common} className={selectClass} value={String(value ?? "")} onChange={(e) => set(field.key, e.target.value)} disabled={images === null}>
                                            <option value="">{images === null ? t("projectData.loading") : "—"}</option>
                                            {(images ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.label || asset.originalName}</option>)}
                                        </select>
                                    );
                                    break;
                                default: {
                                    const type: Record<RecordFieldType, string> = { text: "text", longtext: "text", number: "number", boolean: "checkbox", date: "date", enum: "text", email: "email", url: "url", image: "text", ref: "text" };
                                    control = (
                                        <Input
                                            {...common}
                                            type={type[field.type]}
                                            value={String(value ?? "")}
                                            maxLength={field.type === "text" ? field.maxLength : undefined}
                                            min={field.min}
                                            max={field.max}
                                            step={field.type === "number" ? "any" : undefined}
                                            onChange={(e) => set(field.key, e.target.value)}
                                        />
                                    );
                                }
                            }
                            return (
                                <div key={field.key} className={cn("grid gap-1", field.type === "boolean" && "flex items-center gap-2")}>
                                    <Label htmlFor={id}>
                                        {field.label}
                                        {field.required ? <span aria-hidden="true" className="text-destructive"> *</span> : null}
                                        {field.required ? <span className="sr-only"> ({t("projectRecords.required")})</span> : null}
                                    </Label>
                                    {control}
                                    {error ? <p id={`${id}-error`} className="text-xs text-destructive">{error}</p> : null}
                                </div>
                            );
                        })}
                        {definition.kind === "content" ? (
                            <div className="grid gap-1">
                                <Label htmlFor="record-status">{t("projectRecords.status.label")}</Label>
                                <select id="record-status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as RecordStatus)}>
                                    <option value="draft">{t("projectRecords.status.draft")}</option>
                                    <option value="published">{t("projectRecords.status.published")}</option>
                                </select>
                                <p className="text-xs text-muted-foreground">{t("projectRecords.status.hint")}</p>
                            </div>
                        ) : null}
                    </div>
                    {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>{t("projectData.cancel")}</Button>
                        <Button type="submit" disabled={saving}>{saving ? t("projectRecords.saving") : t("projectRecords.save")}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

// ── Collection: blueprint or definition ─────────────────────────────────────────────────────────

type DraftField = RecordFieldInput & { isNew: boolean; optionsText: string };

function draftOf(definition: RecordCollectionDefinition | undefined, titleLabel: string): { label: string; kind: "content" | "table"; isPublic: boolean; titleField: string; fields: DraftField[] } {
    if (!definition) {
        return {
            label: "",
            kind: "content",
            isPublic: false,
            titleField: "title",
            fields: [{ key: "title", label: titleLabel, type: "text", required: true, isNew: false, optionsText: "" }],
        };
    }
    return {
        label: definition.label,
        kind: definition.kind,
        isPublic: definition.access === "public_read",
        titleField: definition.titleField,
        fields: definition.fields.map((field) => ({ ...field, isNew: false, optionsText: (field.options ?? []).join(", ") })),
    };
}

function CollectionDialog({
    projectId,
    token,
    collections,
    editing,
    onClose,
    onSaved,
}: {
    projectId: string;
    token: string;
    collections: RecordCollectionDto[];
    editing: RecordCollectionDto | null;
    onClose: () => void;
    onSaved: (message: string, focusId?: string) => Promise<void>;
}) {
    const { t } = useTranslation();
    const errorText = useErrorText();
    const [mode, setMode] = useState<"blueprint" | "custom">(editing ? "custom" : "blueprint");
    const [blueprint, setBlueprint] = useState<RecordBlueprintId | null>(null);
    const [draft, setDraft] = useState(() => draftOf(editing?.definition, t("projectRecords.defaultTitleField")));
    // Inside the new Project Hub, a dismiss (Esc, outside click) with edits asks first.
    const [initialDraft] = useState(() => JSON.stringify(draft));
    useHubDirty(JSON.stringify(draft) !== initialDraft || blueprint !== null);
    const dismiss = useHubGuardedClose(onClose);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const takenIds = collections.map((collection) => collection.definition.id);
    const collectionId = editing?.definition.id ?? collectionIdFromLabel(draft.label || "collezione", takenIds);

    const blueprintTaken = (id: RecordBlueprintId) => RECORD_BLUEPRINTS[id].collections.some((collection) => takenIds.includes(collection.id));

    function updateField(index: number, patch: Partial<DraftField>) {
        setDraft((current) => {
            const fields = current.fields.map((field, i) => {
                if (i !== index) return field;
                const next = { ...field, ...patch };
                if (patch.label !== undefined && field.isNew) {
                    next.key = fieldKeyFromLabel(patch.label || "campo", current.fields.filter((_, j) => j !== index).map((f) => f.key));
                }
                if (next.unique) next.indexed = true;
                return next;
            });
            const titleStillValid = fields.some((field) => field.key === current.titleField);
            return { ...current, fields, titleField: titleStillValid ? current.titleField : fields[0]?.key ?? "" };
        });
    }

    function definitionOf(): RecordCollectionDefinitionInput {
        return {
            id: collectionId,
            label: draft.label.trim(),
            kind: draft.kind,
            access: draft.kind === "content" && draft.isPublic ? "public_read" : "owner_only",
            titleField: draft.titleField,
            fields: draft.fields.map(({ isNew: _isNew, optionsText, ...field }) => {
                const clean: RecordFieldInput = { key: field.key, label: field.label.trim(), type: field.type, required: field.required ?? false, indexed: field.indexed ?? false, unique: field.unique ?? false, public: field.public ?? false };
                if ((field.type === "text" || field.type === "longtext") && field.maxLength) clean.maxLength = field.maxLength;
                if (field.type === "number") {
                    if (field.min !== undefined) clean.min = field.min;
                    if (field.max !== undefined) clean.max = field.max;
                }
                if (field.type === "enum") clean.options = optionsText.split(",").map((option) => option.trim()).filter(Boolean);
                if (field.type === "ref") clean.refCollection = field.refCollection || collections[0]?.definition.id || collectionId;
                if (!["text", "email", "url"].includes(field.type)) clean.unique = false;
                if (field.type === "longtext") clean.indexed = false;
                return clean;
            }),
        };
    }

    async function save(event: React.FormEvent) {
        event.preventDefault();
        setError(null);
        setSaving(true);
        try {
            if (mode === "blueprint") {
                if (!blueprint) {
                    setError(t("projectRecords.pickBlueprint"));
                    return;
                }
                const { collections: created } = await createRecordCollections(token, projectId, { blueprint });
                await onSaved(t("projectRecords.blueprintCreated", { label: RECORD_BLUEPRINTS[blueprint].label }), created[created.length - 1]?.definition.id);
                return;
            }
            const definition = definitionOf();
            const parsed = recordCollectionDefinitionSchema.safeParse(definition);
            if (!parsed.success) {
                const first = parsed.error.issues[0];
                setError(t("projectRecords.invalidDefinition", { detail: first ? `${first.path.join(".")} ${first.message}`.trim() : "" }));
                return;
            }
            if (editing) {
                const updated = await updateRecordCollection(token, projectId, editing.definition.id, definition);
                await onSaved(updated.schemaVersion > editing.schemaVersion ? t("projectRecords.collectionSavedNewVersion", { version: updated.schemaVersion }) : t("projectRecords.collectionSaved"));
            } else {
                await createRecordCollections(token, projectId, { collection: definition });
                await onSaved(t("projectRecords.collectionCreated", { label: definition.label }), definition.id);
            }
        } catch (caught) {
            setError(errorText(caught));
        } finally {
            setSaving(false);
        }
    }

    const titleCandidates = draft.fields.filter((field) => field.type === "text" && field.required);

    return (
        <Dialog open onOpenChange={(open) => !open && dismiss()}>
            <DialogContent className="max-w-3xl w-[calc(100vw-2rem)]">
                <form className="grid gap-4" onSubmit={(event) => void save(event)} noValidate>
                    <DialogHeader>
                        <DialogTitle>{editing ? t("projectRecords.editCollectionTitle", { label: editing.definition.label }) : t("projectRecords.newCollection")}</DialogTitle>
                        <DialogDescription>{editing ? t("projectRecords.editCollectionHint") : t("projectRecords.newCollectionHint")}</DialogDescription>
                    </DialogHeader>

                    {!editing ? (
                        <div role="radiogroup" aria-label={t("projectRecords.newCollection")} className="flex gap-2">
                            {(["blueprint", "custom"] as const).map((option) => (
                                <Button key={option} type="button" role="radio" aria-checked={mode === option} variant={mode === option ? "default" : "outline"} size="sm" onClick={() => setMode(option)}>
                                    {t(`projectRecords.mode.${option}`)}
                                </Button>
                            ))}
                        </div>
                    ) : null}

                    <div className="max-h-[60vh] overflow-auto pr-1 grid gap-3">
                        {mode === "blueprint" && !editing ? (
                            <fieldset className="grid gap-2">
                                <legend className="sr-only">{t("projectRecords.mode.blueprint")}</legend>
                                {RECORD_BLUEPRINT_IDS.map((id) => {
                                    const taken = blueprintTaken(id);
                                    return (
                                        <label key={id} className={cn("flex gap-3 rounded-md border p-3 cursor-pointer", blueprint === id ? "border-primary bg-primary/10" : "border-border", taken && "opacity-50 cursor-not-allowed")}>
                                            <input type="radio" name="blueprint" value={id} disabled={taken} checked={blueprint === id} onChange={() => setBlueprint(id)} className="mt-1" />
                                            <span>
                                                <span className="block text-sm font-medium text-foreground">{RECORD_BLUEPRINTS[id].label}</span>
                                                <span className="block text-xs text-muted-foreground">{RECORD_BLUEPRINTS[id].description}</span>
                                                {taken ? <span className="block text-xs text-muted-foreground">{t("projectRecords.blueprintTaken")}</span> : null}
                                            </span>
                                        </label>
                                    );
                                })}
                            </fieldset>
                        ) : (
                            <>
                                <div className="grid sm:grid-cols-2 gap-3">
                                    <div className="grid gap-1">
                                        <Label htmlFor="collection-label">{t("projectRecords.collectionLabel")}</Label>
                                        <Input id="collection-label" value={draft.label} maxLength={80} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
                                        <p className="text-xs text-muted-foreground">{t("projectRecords.collectionId", { id: collectionId })}</p>
                                    </div>
                                    <div className="grid gap-1">
                                        <Label htmlFor="collection-kind">{t("projectRecords.kind.label")}</Label>
                                        <select id="collection-kind" className={selectClass} value={draft.kind} disabled={editing !== null} onChange={(e) => setDraft({ ...draft, kind: e.target.value as "content" | "table" })}>
                                            <option value="content">{t("projectRecords.kind.content")}</option>
                                            <option value="table">{t("projectRecords.kind.table")}</option>
                                        </select>
                                    </div>
                                    {draft.kind === "content" ? (
                                        <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
                                            <input type="checkbox" checked={draft.isPublic} onChange={(e) => setDraft({ ...draft, isPublic: e.target.checked })} className="h-4 w-4" />
                                            {t("projectRecords.publicRead")}
                                        </label>
                                    ) : null}
                                    <div className="grid gap-1">
                                        <Label htmlFor="collection-title-field">{t("projectRecords.titleField")}</Label>
                                        <select id="collection-title-field" className={selectClass} value={draft.titleField} onChange={(e) => setDraft({ ...draft, titleField: e.target.value })}>
                                            {titleCandidates.length === 0 ? <option value="">—</option> : null}
                                            {titleCandidates.map((field) => <option key={field.key} value={field.key}>{field.label || field.key}</option>)}
                                        </select>
                                    </div>
                                </div>

                                <table className="w-full text-sm">
                                    <caption className="text-left text-sm font-medium text-foreground pb-1">{t("projectRecords.fields")}</caption>
                                    <thead className="text-xs text-muted-foreground">
                                        <tr>
                                            <th scope="col" className="text-left font-medium py-1 pr-2">{t("projectRecords.field.label")}</th>
                                            <th scope="col" className="text-left font-medium py-1 pr-2">{t("projectRecords.field.type")}</th>
                                            <th scope="col" className="text-left font-medium py-1 pr-2">{t("projectRecords.field.details")}</th>
                                            <th scope="col" className="font-medium py-1 pr-2">{t("projectRecords.field.required")}</th>
                                            <th scope="col" className="font-medium py-1 pr-2">{t("projectRecords.field.unique")}</th>
                                            <th scope="col" className="font-medium py-1 pr-2">{t("projectRecords.field.public")}</th>
                                            <th scope="col" className="py-1"><span className="sr-only">{t("projectData.columns.actions")}</span></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {draft.fields.map((field, index) => (
                                            <tr key={index} className="border-t border-border align-top">
                                                <td className="py-1 pr-2">
                                                    <Input aria-label={t("projectRecords.field.label")} value={field.label} maxLength={80} onChange={(e) => updateField(index, { label: e.target.value })} />
                                                    <span className="text-[11px] text-muted-foreground">{field.key}</span>
                                                </td>
                                                <td className="py-1 pr-2">
                                                    <select aria-label={t("projectRecords.field.type")} className={selectClass} value={field.type} onChange={(e) => updateField(index, { type: e.target.value as RecordFieldType })}>
                                                        {RECORD_FIELD_TYPES.map((type) => <option key={type} value={type}>{t(`projectRecords.types.${type}`)}</option>)}
                                                    </select>
                                                </td>
                                                <td className="py-1 pr-2">
                                                    {field.type === "enum" ? (
                                                        <Input aria-label={t("projectRecords.field.options")} placeholder={t("projectRecords.field.options")} value={field.optionsText} onChange={(e) => updateField(index, { optionsText: e.target.value })} />
                                                    ) : field.type === "ref" ? (
                                                        <select aria-label={t("projectRecords.field.refCollection")} className={selectClass} value={field.refCollection ?? ""} onChange={(e) => updateField(index, { refCollection: e.target.value })}>
                                                            <option value="">—</option>
                                                            {collections.map((c) => <option key={c.definition.id} value={c.definition.id}>{c.definition.label}</option>)}
                                                        </select>
                                                    ) : null}
                                                </td>
                                                <td className="py-1 pr-2 text-center">
                                                    <input type="checkbox" aria-label={t("projectRecords.field.required")} checked={field.required ?? false} onChange={(e) => updateField(index, { required: e.target.checked })} className="h-4 w-4 mt-2" />
                                                </td>
                                                <td className="py-1 pr-2 text-center">
                                                    <input type="checkbox" aria-label={t("projectRecords.field.unique")} disabled={!["text", "email", "url"].includes(field.type)} checked={field.unique ?? false} onChange={(e) => updateField(index, { unique: e.target.checked, indexed: e.target.checked || field.indexed })} className="h-4 w-4 mt-2" />
                                                </td>
                                                <td className="py-1 pr-2 text-center">
                                                    <input type="checkbox" aria-label={t("projectRecords.field.public")} checked={field.public ?? false} onChange={(e) => updateField(index, { public: e.target.checked })} className="h-4 w-4 mt-2" />
                                                </td>
                                                <td className="py-1 text-right">
                                                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={t("projectRecords.field.remove")} disabled={draft.fields.length <= 1}
                                                        onClick={() => setDraft((current) => {
                                                            const fields = current.fields.filter((_, i) => i !== index);
                                                            return { ...current, fields, titleField: fields.some((f) => f.key === current.titleField) ? current.titleField : fields[0]?.key ?? "" };
                                                        })}>
                                                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                    </Button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                <div>
                                    <Button type="button" variant="outline" size="sm" className="gap-1.5"
                                        onClick={() => setDraft((current) => ({
                                            ...current,
                                            fields: [...current.fields, { key: fieldKeyFromLabel("campo", current.fields.map((f) => f.key)), label: "", type: "text", isNew: true, optionsText: "" }],
                                        }))}>
                                        <Plus className="w-4 h-4" aria-hidden="true" />
                                        {t("projectRecords.field.add")}
                                    </Button>
                                </div>
                                {editing ? <p className="text-xs text-muted-foreground">{t("projectRecords.versionHint")}</p> : null}
                            </>
                        )}
                    </div>

                    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>{t("projectData.cancel")}</Button>
                        <Button type="submit" disabled={saving}>{saving ? t("projectRecords.saving") : editing ? t("projectRecords.save") : t("projectRecords.create")}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function DeleteCollectionDialog({ target, onCancel, onConfirm }: { target: RecordCollectionDto | null; onCancel: () => void; onConfirm: (confirm: string) => void }) {
    const { t } = useTranslation();
    const [typed, setTyped] = useState("");
    const matches = target !== null && typed.trim() === target.definition.id;
    useEffect(() => setTyped(""), [target]);

    return (
        <Dialog open={target !== null} onOpenChange={(value) => !value && onCancel()}>
            <DialogContent className="max-w-md">
                <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (matches) onConfirm(typed.trim()); }}>
                    <DialogHeader>
                        <DialogTitle>{t("projectRecords.deleteCollectionTitle", { label: target?.definition.label ?? "" })}</DialogTitle>
                        <DialogDescription>{t("projectData.clearBody", { count: target?.records ?? 0 })}</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-1.5">
                        <Label htmlFor="records-collection-confirm">{t("projectData.clearTypeToConfirm", { id: target?.definition.id ?? "" })}</Label>
                        <Input id="records-collection-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={target?.definition.id} />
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
