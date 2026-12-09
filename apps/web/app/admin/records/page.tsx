"use client";

/**
 * Superadmin → Records: the outgoing e-mail log (status, provider code, masked recipient — never a
 * body) and the export register of project data (who downloaded which view — never the content).
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { EmailLogEntryDto, EmailLogSearchInput, ProjectDataExportEntryDto } from "@andy-code-cat/contracts";
import { AdminTabs, useTabParam } from "@/components/admin/AdminUi";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { useAdminV2 } from "@/components/admin-v2/AdminV2Context";
import { EmailDailyQuotaPanel } from "@/components/admin-v2/EmailDailyQuotaPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getToken } from "@/lib/token-store";
import { listAllDataExports, retryEmail, searchEmailLog } from "@/lib/api/adminRecords";
import { localDayRange } from "@/components/projectData/projectDataView";

const TABS = ["emails", "exports"] as const;
type Tab = (typeof TABS)[number];

const STATUS_VARIANT: Record<EmailLogEntryDto["status"], "success" | "secondary" | "destructive" | "outline"> = {
    sent: "success",
    queued: "secondary",
    sending: "outline",
    failed: "destructive",
    expired: "outline",
};

function when(iso?: string): string {
    return iso ? new Date(iso).toLocaleString() : "—";
}

export default function AdminRecordsPage() {
    const { t } = useTranslation();
    const [tab, setTab] = useTabParam<Tab>(TABS, "emails");
    // New interface: the two tabs are two sidebar sections (Email in uscita, Esportazioni dati).
    const { beta } = useAdminV2();
    return (
        <>
            <AdminHeader
                eyebrow={t("adminPages.config.eyebrow")}
                title={t("adminV2.groups.records")}
                description={t("adminPages.records.description")}
            />
            {!beta && (
                <AdminTabs<Tab>
                    tabs={[{ id: "emails", label: t("adminPages.records.tabs.emails") }, { id: "exports", label: t("adminPages.records.tabs.exports") }]}
                    value={tab}
                    onChange={setTab}
                />
            )}
            {tab === "emails" ? <EmailLogPanel /> : <ExportRegisterPanel />}
        </>
    );
}

function EmailLogPanel() {
    const { t } = useTranslation();
    const [status, setStatus] = useState<"" | EmailLogEntryDto["status"]>("");
    const [projectId, setProjectId] = useState("");
    const [email, setEmail] = useState("");
    const [messageId, setMessageId] = useState("");
    const [fromDay, setFromDay] = useState("");
    const [toDay, setToDay] = useState("");
    const [items, setItems] = useState<EmailLogEntryDto[]>([]);
    const [next, setNext] = useState<string | undefined>();
    const [loading, setLoading] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);

    const filters = useCallback((): Partial<EmailLogSearchInput> => ({
        ...(status ? { status } : {}),
        ...(/^[a-f0-9]{24}$/.test(projectId.trim()) ? { projectId: projectId.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(messageId.trim() ? { messageId: messageId.trim() } : {}),
        ...localDayRange(fromDay, toDay),
        limit: 50,
    }), [status, projectId, email, messageId, fromDay, toDay]);

    const load = useCallback(async (before?: string) => {
        const token = getToken();
        if (!token) return;
        setLoading(true);
        setNotice(null);
        try {
            const page = await searchEmailLog(token, { ...filters(), ...(before ? { before } : {}) });
            setItems((current) => (before ? [...current, ...page.items] : page.items));
            setNext(page.nextBefore);
        } catch (error) {
            setNotice(error instanceof Error ? error.message : t("adminPages.records.emails.loadFailed"));
        } finally {
            setLoading(false);
        }
    }, [filters]);

    useEffect(() => { void load(); }, []); // first page once; later loads come from the form

    const retry = async (id: string) => {
        const token = getToken();
        if (!token) return;
        try {
            await retryEmail(token, id);
            setNotice(t("adminPages.records.emails.requeued"));
            await load();
        } catch (error) {
            setNotice(error instanceof Error ? error.message : t("adminPages.records.emails.retryRefused"));
        }
    };

    return (
        <section className="space-y-4" aria-label={t("adminPages.records.tabs.emails")}>
            <EmailDailyQuotaPanel />
            <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void load(); }}>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="email-log-status" className="text-xs text-muted-foreground">{t("adminPages.common.status")}</Label>
                    <select id="email-log-status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground">
                        <option value="">{t("adminPages.common.all")}</option>
                        <option value="queued">{t("adminPages.records.emails.status.queued")}</option>
                        <option value="sending">{t("adminPages.records.emails.status.sending")}</option>
                        <option value="sent">{t("adminPages.records.emails.status.sent")}</option>
                        <option value="failed">{t("adminPages.records.emails.status.failed")}</option>
                        <option value="expired">{t("adminPages.records.emails.status.expired")}</option>
                    </select>
                </div>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="email-log-project" className="text-xs text-muted-foreground">{t("adminPages.records.emails.projectId")}</Label>
                    <Input id="email-log-project" value={projectId} onChange={(event) => setProjectId(event.target.value)} className="h-9 w-[16rem] font-mono" />
                </div>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="email-log-recipient" className="text-xs text-muted-foreground">{t("adminPages.records.emails.recipient")}</Label>
                    <Input id="email-log-recipient" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} className="h-9 w-[16rem]" />
                </div>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="email-log-message" className="text-xs text-muted-foreground">Message-ID</Label>
                    <Input id="email-log-message" value={messageId} onChange={(event) => setMessageId(event.target.value)} className="h-9 w-[14rem]" />
                </div>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="email-log-from" className="text-xs text-muted-foreground">{t("adminPages.records.emails.from")}</Label>
                    <Input id="email-log-from" type="date" value={fromDay} onChange={(event) => setFromDay(event.target.value)} className="h-9 w-[10.5rem]" />
                </div>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="email-log-to" className="text-xs text-muted-foreground">{t("adminPages.records.emails.to")}</Label>
                    <Input id="email-log-to" type="date" value={toDay} onChange={(event) => setToDay(event.target.value)} className="h-9 w-[10.5rem]" />
                </div>
                <Button type="submit" size="sm" className="h-9" disabled={loading}>{t("adminPages.common.search")}</Button>
            </form>
            <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{notice}</p>
            <div className="overflow-auto rounded-md border border-border">
                <table className="w-full text-sm">
                    <caption className="sr-only">{t("adminPages.records.emails.caption")}</caption>
                    <thead className="bg-muted text-muted-foreground text-xs">
                        <tr>
                            <th scope="col" className="text-left font-medium px-3 py-2 whitespace-nowrap">{t("adminPages.records.emails.created")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.common.status")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.records.emails.recipientCol")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.records.emails.project")}</th>
                            <th scope="col" className="text-right font-medium px-3 py-2">{t("adminPages.records.emails.attempts")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.records.emails.provider")}</th>
                            <th scope="col" className="text-right font-medium px-3 py-2"><span className="sr-only">{t("adminPages.common.actions")}</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.length === 0 ? (
                            <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">{loading ? t("adminPages.common.loading") : t("adminPages.records.emails.empty")}</td></tr>
                        ) : items.map((item) => (
                            <tr key={item.id} className="border-t border-border align-top">
                                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{when(item.createdAt)}</td>
                                <td className="px-3 py-2"><Badge variant={STATUS_VARIANT[item.status]}>{t(`adminPages.records.emails.status.${item.status}`, { defaultValue: item.status })}</Badge></td>
                                <td className="px-3 py-2 font-mono text-xs text-foreground">{item.toMasked}</td>
                                <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{item.projectId ?? "—"}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{item.attempts}</td>
                                <td className="px-3 py-2 text-xs text-muted-foreground">
                                    {item.status === "sent" ? `${when(item.sentAt)}${item.messageId ? ` · ${item.messageId}` : ""}` : null}
                                    {item.lastErrorCode ? `${item.lastErrorCode}${item.lastError ? ` · ${item.lastError}` : ""}` : null}
                                    {item.status === "queued" && item.nextAttemptAt ? t("adminPages.records.emails.next", { date: when(item.nextAttemptAt) }) : null}
                                </td>
                                <td className="px-3 py-1 text-right">
                                    {item.status === "failed" ? (
                                        <Button variant="outline" size="sm" onClick={() => void retry(item.id)}>{t("adminPages.records.emails.retry")}</Button>
                                    ) : null}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {next ? <Button variant="outline" size="sm" disabled={loading} onClick={() => void load(next)}>{t("adminPages.common.loadMore")}</Button> : null}
        </section>
    );
}

function ExportRegisterPanel() {
    const { t } = useTranslation();
    const [projectId, setProjectId] = useState("");
    const [items, setItems] = useState<ProjectDataExportEntryDto[]>([]);
    const [next, setNext] = useState<string | undefined>();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async (before?: string) => {
        const token = getToken();
        if (!token) return;
        setLoading(true);
        setError(null);
        try {
            const id = projectId.trim();
            const page = await listAllDataExports(token, { limit: 50, before, ...(/^[a-f0-9]{24}$/.test(id) ? { projectId: id } : {}) });
            setItems((current) => (before ? [...current, ...page.items] : page.items));
            setNext(page.nextBefore);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : t("adminPages.records.exports.loadFailed"));
        } finally {
            setLoading(false);
        }
    }, [projectId]);

    useEffect(() => { void load(); }, []); // first page once

    return (
        <section className="space-y-4" aria-label={t("adminPages.records.tabs.exports")}>
            <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void load(); }}>
                <div className="flex flex-col gap-1">
                    <Label htmlFor="exports-project" className="text-xs text-muted-foreground">{t("adminPages.records.emails.projectId")}</Label>
                    <Input id="exports-project" value={projectId} onChange={(event) => setProjectId(event.target.value)} className="h-9 w-[16rem] font-mono" />
                </div>
                <Button type="submit" size="sm" className="h-9" disabled={loading}>{t("adminPages.common.search")}</Button>
            </form>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <div className="overflow-auto rounded-md border border-border">
                <table className="w-full text-sm">
                    <caption className="sr-only">{t("adminPages.records.exports.caption")}</caption>
                    <thead className="bg-muted text-muted-foreground text-xs">
                        <tr>
                            <th scope="col" className="text-left font-medium px-3 py-2 whitespace-nowrap">{t("adminPages.records.exports.when")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.records.emails.project")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.records.exports.user")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.records.exports.what")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">{t("adminPages.records.exports.view")}</th>
                            <th scope="col" className="text-right font-medium px-3 py-2">{t("adminPages.records.exports.rows")}</th>
                            <th scope="col" className="text-left font-medium px-3 py-2">SHA-256</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.length === 0 ? (
                            <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">{loading ? t("adminPages.common.loading") : t("adminPages.records.exports.empty")}</td></tr>
                        ) : items.map((entry) => (
                            <tr key={entry.id} className="border-t border-border">
                                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{when(entry.at)}</td>
                                <td className="px-3 py-2 font-mono text-xs">{entry.projectId}</td>
                                <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{entry.userId}</td>
                                <td className="px-3 py-2 whitespace-nowrap">{`${entry.capability} · ${entry.format.toUpperCase()}`}</td>
                                <td className="px-3 py-2 text-xs text-muted-foreground">
                                    {[
                                        entry.groupId ? t("adminPages.records.exports.group", { id: entry.groupId }) : null,
                                        entry.filter.search ? t("adminPages.records.exports.search", { search: entry.filter.search }) : null,
                                        entry.filter.from || entry.filter.to ? `${when(entry.filter.from)} → ${when(entry.filter.to)}` : null,
                                        entry.filter.subject ? t("adminPages.records.exports.subject") : null,
                                    ].filter(Boolean).join(" · ") || t("adminPages.records.exports.allData")}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">{entry.rows}</td>
                                <td className="px-3 py-2 font-mono text-xs text-muted-foreground" title={entry.sha256}>{entry.sha256.slice(0, 12)}…</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {next ? <Button variant="outline" size="sm" disabled={loading} onClick={() => void load(next)}>{t("adminPages.common.loadMore")}</Button> : null}
        </section>
    );
}
