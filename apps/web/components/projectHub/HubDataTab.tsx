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
    /** The project ZIP (site + data) — offered only where the workspace can build it. */
    onExportZip?: () => void;
}

/** DATI tab of the Project Hub: forms, Arcade, records and exports, one sub-tab each. */
export function HubDataTab({ projectId, token, active, sub, onSubChange, onExportZip }: HubDataTabProps) {
    const { t } = useTranslation();
    const items = HUB_SUBTABS.dati.map((id) => ({ id, label: t(`hub.data.sub.${id}`) }));
    // Bumped after a data-subject erasure so the table reloads.
    const [formsVersion, setFormsVersion] = useState(0);

    return (
        <div className="flex flex-col gap-3 min-h-0 flex-1">
            <HubTabList items={items} selected={sub} onSelect={onSubChange} label={t("hub.data.subLabel")} idPrefix="hub-data" variant="pills" />
            <div id="hub-data-panel" role="tabpanel" aria-labelledby={`hub-data-tab-${sub}`} className="flex flex-col gap-3 min-h-0 flex-1">
                {sub === "moduli" ? (
                    <>
                        <DisclosurePanel title={t("config.forms.title")} subtitle={t("hub.data.formSettingsSubtitle")}>
                            <FormSettingsPanel active={active} token={token} projectId={projectId} />
                        </DisclosurePanel>
                        <DataNotificationSettings projectId={projectId} token={token} active={active} compact />
                        <DisclosurePanel title={t("hub.subject.title")} subtitle={t("hub.subject.subtitle")}>
                            <FormSubjectTool projectId={projectId} token={token} onErased={() => setFormsVersion((n) => n + 1)} />
                        </DisclosurePanel>
                        <ProjectDataPanel key={`moduli-${formsVersion}`} projectId={projectId} active={active} capabilityIds={DATA_SUBTAB_CAPABILITIES.moduli} />
                    </>
                ) : sub === "arcade" ? (
                    <ProjectDataPanel key="arcade" projectId={projectId} active={active} capabilityIds={DATA_SUBTAB_CAPABILITIES.arcade} />
                ) : sub === "record" ? (
                    <ProjectDataPanel key="record" projectId={projectId} active={active} capabilityIds={DATA_SUBTAB_CAPABILITIES.record} />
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
