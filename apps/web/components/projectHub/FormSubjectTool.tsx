"use client";

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Search, Trash2 } from "lucide-react";
import type { FormSubjectMatchesDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadFormSubjectExport, eraseFormSubject, findFormSubject } from "@/lib/api/projectData";

interface FormSubjectToolProps {
    projectId: string;
    token: string;
    /** Called after an erasure, so the table reloads. */
    onErased?: () => void;
}

/**
 * Requests of a person about their form submissions (GDPR arts. 15–17): find them by the exact
 * e-mail address they used, give them a copy, or erase them after a typed confirmation.
 * The address is sent in request bodies only and is never written to the export register.
 */
export function FormSubjectTool({ projectId, token, onErased }: FormSubjectToolProps) {
    const { t, i18n } = useTranslation();
    const [email, setEmail] = useState("");
    const [result, setResult] = useState<FormSubjectMatchesDto | null>(null);
    const [searched, setSearched] = useState("");
    const [confirm, setConfirm] = useState("");
    const [busy, setBusy] = useState<"find" | "export" | "erase" | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    const normalized = email.trim().toLowerCase();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);

    const find = async () => {
        setBusy("find");
        setMessage(null);
        setConfirm("");
        try {
            setResult(await findFormSubject(token, projectId, normalized));
            setSearched(normalized);
        } catch {
            setMessage(t("hub.subject.error"));
        } finally {
            setBusy(null);
        }
    };

    const exportCopy = async () => {
        setBusy("export");
        setMessage(null);
        try {
            await downloadFormSubjectExport(projectId, searched);
            setMessage(t("hub.subject.exported"));
        } catch {
            setMessage(t("hub.subject.error"));
        } finally {
            setBusy(null);
        }
    };

    const erase = async () => {
        setBusy("erase");
        setMessage(null);
        try {
            const { removed } = await eraseFormSubject(token, projectId, searched, confirm);
            setMessage(t("hub.subject.erased", { count: removed }));
            setResult({ total: 0, items: [] });
            setConfirm("");
            onErased?.();
        } catch {
            setMessage(t("hub.subject.error"));
        } finally {
            setBusy(null);
        }
    };

    const canErase = Boolean(result && result.total > 0 && confirm.trim().toLowerCase() === searched);

    return (
        <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{t("hub.subject.hint")}</p>
            <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => { event.preventDefault(); if (valid) void find(); }}
            >
                <div className="flex flex-col gap-1 flex-1 min-w-[14rem]">
                    <Label htmlFor="hub-subject-email" className="text-xs text-muted-foreground">{t("hub.subject.email")}</Label>
                    <Input id="hub-subject-email" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@esempio.it" />
                </div>
                <Button type="submit" variant="outline" size="sm" className="h-9 gap-1.5" disabled={!valid || busy !== null}>
                    <Search className="w-4 h-4" aria-hidden="true" />
                    {t("hub.subject.find")}
                </Button>
            </form>

            {result ? (
                <div className="space-y-3" aria-live="polite">
                    <p className="text-sm text-foreground">{t("hub.subject.found", { count: result.total })}</p>
                    {result.items.length > 0 ? (
                        <ul className="list-none p-0 m-0 space-y-1 max-h-48 overflow-auto rounded-md border border-border">
                            {result.items.map((item) => (
                                <li key={item.id} className="px-3 py-1.5 text-xs text-muted-foreground border-b border-border last:border-b-0">
                                    {new Date(item.createdAt).toLocaleString(i18n.language || undefined)} · {item.groupId}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                    {result.total > 0 ? (
                        <div className="flex flex-wrap items-end gap-2">
                            <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled={busy !== null} onClick={() => void exportCopy()}>
                                <Download className="w-4 h-4" aria-hidden="true" />
                                {t("hub.subject.export")}
                            </Button>
                            <div className="flex flex-col gap-1 min-w-[14rem]">
                                <Label htmlFor="hub-subject-confirm" className="text-xs text-muted-foreground">{t("hub.subject.confirmLabel")}</Label>
                                <Input id="hub-subject-confirm" autoComplete="off" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
                            </div>
                            <Button variant="destructive" size="sm" className="h-9 gap-1.5" disabled={!canErase || busy !== null} onClick={() => void erase()}>
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                {t("hub.subject.erase", { count: result.total })}
                            </Button>
                        </div>
                    ) : null}
                </div>
            ) : null}
            <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
        </div>
    );
}
