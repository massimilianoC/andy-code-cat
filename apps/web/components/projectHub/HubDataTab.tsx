"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, PackageOpen } from "lucide-react";
import type { ProjectDataSummaryDto } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DisclosurePanel } from "@/components/ui/disclosure-panel";
import { ProjectDataPanel } from "@/components/projectData/ProjectDataDialog";
import { FormSettingsPanel } from "@/components/forms/FormSettingsDialog";
import { downloadProjectDataExport, getProjectDataSummary, type ProjectDataExportFormat } from "@/lib/api/projectData";
import { HubTabList } from "./HubTabList";
import { DataNotificationSettings } from "./DataNotificationSettings";
import { ExportRegisterList } from "./ExportRegisterList";
import { FormSubjectTool } from "./FormSubjectTool";
import { DATA_SUBTAB_CAPABILITIES, HUB_SUBTABS } from "./projectHubNav";

interface HubDataTabProps {
    projectId: string;
    token: string;
    active: boolean;
    sub: string;
    onSubChange: (sub: string) => void;
    /** The new interface lists the sub-sections in its sidebar: no pills here. */
    hideSubNav?: boolean;
    /** The project ZIP (site + data) — offered only where the workspace can build it. */
    onExportZip?: () => void;
    /** The hub's shared Refresh / live mode. */
    refreshKey?: number;
}

/** DATI tab of the Project Hub: forms, Arcade, records and exports, one sub-tab each. */
export function HubDataTab({ projectId, token, active, sub, onSubChange, onExportZip, refreshKey = 0, hideSubNav = false }: HubDataTabProps) {
    const { t } = useTranslation();
    // Bumped after a data-subject erasure so the table reloads.
    const [formsVersion, setFormsVersion] = useState(0);
    // Records per sub-tab, shown as counters so the owner sees at once where data is.
    const [summary, setSummary] = useState<ProjectDataSummaryDto | null>(null);
    const [summaryVersion, setSummaryVersion] = useState(0);
    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        getProjectDataSummary(token, projectId).then((next) => { if (live) setSummary(next); }).catch(() => {});
        return () => { live = false; };
    }, [active, token, projectId, summaryVersion, formsVersion, refreshKey]);
    const countOf = (sub: string): number | undefined => {
        if (!summary || !(sub in DATA_SUBTAB_CAPABILITIES)) return undefined;
        const ids = DATA_SUBTAB_CAPABILITIES[sub as keyof typeof DATA_SUBTAB_CAPABILITIES];
        return summary.capabilities.filter((c) => ids.includes(c.id)).reduce((sum, c) => sum + c.records, 0);
    };
    const refreshCounts = () => setSummaryVersion((n) => n + 1);
    const items = HUB_SUBTABS.dati.map((id) => {
        const count = countOf(id);
        return {
            id,
            label: (
                <span className="inline-flex items-center gap-2">
                    {t(`hub.data.sub.${id}`)}
                    {count !== undefined ? (
                        <span className={count > 0
                            ? "min-w-[1.5rem] rounded-full bg-white/90 px-1.5 text-xs font-bold tabular-nums text-primary"
                            : "min-w-[1.5rem] rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground"}
                        >{count}</span>
                    ) : null}
                </span>
            ),
        };
    });
    const here = countOf(sub);
    const elsewhere = HUB_SUBTABS.dati.filter((id) => id !== sub && (countOf(id) ?? 0) > 0);

    return (
        <div className="flex flex-col gap-3">
            {hideSubNav ? null : <HubTabList items={items} selected={sub} onSelect={onSubChange} label={t("hub.data.subLabel")} idPrefix="hub-data" variant="pills" />}
            {here === 0 && elsewhere.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
                    <span className="text-foreground">{t("hub.data.emptyHere")}</span>
                    {elsewhere.map((id) => (
                        <Button key={id} size="sm" variant="outline" className="h-7" onClick={() => onSubChange(id)}>
                            {t(`hub.data.sub.${id}`)} · {countOf(id)}
                        </Button>
                    ))}
                </div>
            ) : null}
            <div id="hub-data-panel" role="tabpanel" aria-labelledby={`hub-data-tab-${sub}`} className="flex flex-col gap-3">
                {sub === "moduli" ? (
                    <>
                        {/* The data first; everything else in one closed panel below it. */}
                        <ProjectDataPanel key={`moduli-${formsVersion}`} projectId={projectId} active={active} capabilityIds={DATA_SUBTAB_CAPABILITIES.moduli} onChanged={refreshCounts} refreshKey={refreshKey} />
                        <DisclosurePanel title={t("hub.data.formsMoreTitle")} subtitle={t("hub.data.formsMoreSubtitle")}>
                            <div className="space-y-5">
                                <DataNotificationSettings projectId={projectId} token={token} active={active} compact />
                                <section className="space-y-2">
                                    <h4 className="text-sm font-semibold text-foreground">{t("config.forms.title")}</h4>
                                    <FormSettingsPanel active={active} token={token} projectId={projectId} />
                                </section>
                                <section className="space-y-2">
                                    <h4 className="text-sm font-semibold text-foreground">{t("hub.subject.title")}</h4>
                                    <FormSubjectTool projectId={projectId} token={token} onErased={() => setFormsVersion((n) => n + 1)} />
                                </section>
                            </div>
                        </DisclosurePanel>
                    </>
                ) : sub === "arcade" ? (
                    <ProjectDataPanel key="arcade" projectId={projectId} active={active} capabilityIds={DATA_SUBTAB_CAPABILITIES.arcade} onChanged={refreshCounts} refreshKey={refreshKey} />
                ) : sub === "record" ? (
                    <ProjectDataPanel key="record" projectId={projectId} active={active} capabilityIds={DATA_SUBTAB_CAPABILITIES.record} onChanged={refreshCounts} />
                ) : (
                    <>
                        <DataExports projectId={projectId} token={token} active={active} onExportZip={onExportZip} />
                        <ExportRegisterList projectId={projectId} token={token} active={active} />
                    </>
                )}
            </div>
        </div>
    );
}

function DataExports({ projectId, token, active, onExportZip }: { projectId: string; token: string; active: boolean; onExportZip?: () => void }) {
    const { t } = useTranslation();
    const [summary, setSummary] = useState<ProjectDataSummaryDto | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        getProjectDataSummary(token, projectId).then((next) => { if (live) setSummary(next); }).catch(() => {});
        return () => { live = false; };
    }, [active, token, projectId]);

    const run = async (capabilityId: string, format: ProjectDataExportFormat) => {
        setBusy(`${capabilityId}:${format}`);
        setMessage(null);
        try {
            await downloadProjectDataExport(projectId, capabilityId, { format });
        } catch {
            setMessage(t("projectData.exportError"));
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="space-y-6">
            <section className="space-y-2" aria-labelledby="hub-export-zip">
                <h3 id="hub-export-zip" className="text-sm font-semibold text-foreground">{t("hub.data.zipTitle")}</h3>
                <p className="text-xs text-muted-foreground">{t("hub.data.zipHint")}</p>
                {onExportZip ? (
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={onExportZip}>
                        <PackageOpen className="w-4 h-4" aria-hidden="true" />
                        {t("hub.data.zipButton")}
                    </Button>
                ) : (
                    <p className="text-xs text-muted-foreground">{t("hub.data.zipFromWorkspace")}</p>
                )}
            </section>

            <section className="space-y-2" aria-labelledby="hub-export-caps">
                <h3 id="hub-export-caps" className="text-sm font-semibold text-foreground">{t("hub.data.capsTitle")}</h3>
                <ul className="divide-y divide-border rounded-md border border-border list-none p-0 m-0">
                    {(summary?.capabilities ?? []).map((capability) => (
                        <li key={capability.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                            <span className="text-sm text-foreground">{capability.label}</span>
                            <Badge variant={capability.records > 0 ? "accent" : "outline"}>{capability.records}</Badge>
                            <span className="ml-auto flex gap-2">
                                {(["csv", "json"] as const).map((format) => (
                                    <Button
                                        key={format}
                                        variant="outline"
                                        size="sm"
                                        className="gap-1.5"
                                        disabled={capability.records === 0 || busy !== null}
                                        onClick={() => void run(capability.id, format)}
                                    >
                                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                        {busy === `${capability.id}:${format}` ? t("projectData.exporting") : format.toUpperCase()}
                                    </Button>
                                ))}
                            </span>
                        </li>
                    ))}
                </ul>
                <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
            </section>
        </div>
    );
}
