"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Euro, FileText, Image, Info, LayoutGrid, MonitorPlay, Play, Sparkles, Users } from "lucide-react";
import type { KioskDto, KioskOwnerUpdateInput, KioskSettings } from "@andy-code-cat/contracts";
import type { Project } from "@/lib/api/projects";
import { decidePendingItem, deleteKiosk, getMyKiosk, updateKiosk } from "@/lib/api/kiosks";
import { ApiError } from "@/lib/api/call";
import { kioskLaunchHref, kioskReach, kioskShelfIds } from "@/lib/kiosk/kioskHub";
import { librarySourceOf } from "@/lib/generators/library";
import { Button } from "@/components/ui/button";
import { ProjectHubDialog } from "@/components/projectHub/ProjectHubDialog";
import type { HubSection } from "@/components/projectHub/ProjectHub";
import { HUB_TILE } from "@/components/hub-v2/HubSidebar";
import { kioskErrorText } from "./kioskErrors";
import { KioskHubInfo } from "./KioskHubInfo";
import { KioskHubExperience } from "./KioskHubExperience";
import { KioskHubProjects } from "./KioskHubProjects";
import { KioskHubAccess } from "./KioskHubAccess";
import { KioskHubCreate } from "./KioskHubCreate";
import { KioskHubActivity } from "./KioskHubActivity";
import { HubBriefTab } from "@/components/projectHub/HubBriefTab";
import { HubMediaTab } from "@/components/projectHub/HubMediaTab";
import { HubCover } from "@/components/projectHub/HubCover";
import { HubAnalyticsTab } from "@/components/projectHub/HubAnalyticsTab";
import { HubCostsTab } from "@/components/hub-v2/HubCostsTab";
import { kioskAnalyticsScope, type KioskHubSection } from "@/lib/kiosk/kioskHubSections";

export { KIOSK_HUB_SECTIONS, type KioskHubSection } from "@/lib/kiosk/kioskHubSections";

/** What every kiosk section receives: the kiosk, the owner's projects, and the one way to save. */
export interface KioskSectionProps {
    kiosk: KioskDto;
    projects: Project[];
    /** PATCH through the API (which re-checks everything); resolves true when saved. */
    save: (patch: KioskOwnerUpdateInput) => Promise<boolean>;
    saveSettings: (patch: Partial<KioskSettings>) => Promise<boolean>;
}

/**
 * The Kiosk Hub (docs/specs/KIOSK_MODE.md §12.1.4, §12.6 K2): the Project Hub's dialog and sidebar
 * with the kiosk's sections — Info, Esperienza, Progetti, Accesso, Crea — then the Project Hub's own
 * Brief e stile, Media, Analytics and Costi on the kiosk's id (§11): a kiosk is a project, and those
 * routes accept it explicitly (kiosk-aware sandbox) while the artifact routes still refuse it.
 * Every change is saved at once through the API.
 */
export function KioskHubDialog({
    token, kiosk, projects, section, onSection, onClose, onChanged, onDeleted,
}: {
    token: string;
    kiosk: KioskDto;
    projects: Project[];
    section: KioskHubSection;
    onSection: (section: KioskHubSection) => void;
    onClose: () => void;
    onChanged: (kiosk: KioskDto) => void;
    onDeleted: (kioskId: string) => void;
}) {
    const { t } = useTranslation();
    const [error, setError] = useState<string | null>(null);

    const run = useCallback(async (action: () => Promise<{ kiosk: KioskDto }>): Promise<boolean> => {
        try {
            const { kiosk: updated } = await action();
            onChanged(updated);
            setError(null);
            return true;
        } catch (e) {
            setError(kioskErrorText(e, t));
            // The shelf changed meanwhile (a guest's creation, another tab): show the fresh one.
            if (e instanceof ApiError && e.code === "KIOSK_SHELF_CHANGED") {
                await getMyKiosk(token, kiosk.id).then(({ kiosk: fresh }) => onChanged(fresh)).catch(() => undefined);
            }
            return false;
        }
    }, [onChanged, t, token, kiosk.id]);
    const save = useCallback((patch: KioskOwnerUpdateInput) => run(() => updateKiosk(token, kiosk.id, patch)), [run, token, kiosk.id]);
    const saveSettings = useCallback((patch: Partial<KioskSettings>) => save({ settings: patch }), [save]);
    const decide = useCallback((projectId: string, decision: "approve" | "reject") => run(() => decidePendingItem(token, kiosk.id, projectId, decision)), [run, token, kiosk.id]);
    const remove = useCallback(async () => {
        try {
            await deleteKiosk(token, kiosk.id);
            onDeleted(kiosk.id);
        } catch (e) {
            setError(kioskErrorText(e, t));
        }
    }, [token, kiosk.id, onDeleted, t]);

    const props: KioskSectionProps = { kiosk, projects, save, saveSettings };
    const withError = (body: ReactNode) => (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
            {error ? <p role="alert" className="m-0 rounded-md border border-solid border-destructive bg-destructive/10 px-3 py-2 text-label text-destructive">{error}</p> : null}
            {body}
        </div>
    );
    const shelfCount = kioskShelfIds(kiosk, projects).length;
    const reels = (kiosk.settings.generator ?? librarySourceOf(null)!.generator).wheels.length;
    const items: HubSection[] = [
        { key: "info", label: t("kioskHub.nav.info"), icon: <Info className="h-4 w-4" />, tile: HUB_TILE.info, render: () => withError(<KioskHubInfo {...props} onDelete={remove} />) },
        { key: "experience", label: t("kioskHub.nav.experience"), icon: <MonitorPlay className="h-4 w-4" />, tile: HUB_TILE.arcade, render: () => withError(<KioskHubExperience {...props} />) },
        { key: "projects", label: t("kioskHub.nav.projects"), icon: <LayoutGrid className="h-4 w-4" />, tile: HUB_TILE.data, count: shelfCount, render: () => withError(<KioskHubProjects {...props} />) },
        { key: "access", label: t("kioskHub.nav.access"), icon: <Users className="h-4 w-4" />, tile: HUB_TILE.info, count: kiosk.pendingItemIds.length || undefined, render: () => withError(<KioskHubAccess {...props} onDecide={decide} />) },
        { key: "create", label: t("kioskHub.nav.create"), icon: <Sparkles className="h-4 w-4" />, tile: HUB_TILE.record, count: reels, render: () => withError(<KioskHubCreate {...props} />) },
    ];
    // The Project Hub's sections, reused on the kiosk's id (KIOSK_MODE.md §11).
    const projectItems: HubSection[] = [
        {
            key: "brief", label: t("kioskSections.nav.brief"), icon: <FileText className="h-4 w-4" />, tile: HUB_TILE.brief,
            render: () => withError(<>
                <p className="m-0 text-label text-muted-strong">{t("kioskSections.brief.lead")}</p>
                <HubBriefTab projectId={kiosk.id} token={token} active />
            </>),
        },
        {
            key: "media", label: t("kioskSections.nav.media"), icon: <Image className="h-4 w-4" />, tile: HUB_TILE.media,
            render: () => withError(<>
                <p className="m-0 text-label text-muted-strong">{t("kioskSections.media.lead")}</p>
                <HubCover projectId={kiosk.id} token={token} active projectName={kiosk.title} coverAssetId={kiosk.coverAssetId}
                    allowGenerate={false} autoHint={t("kioskSections.media.noCover")}
                    onChanged={(coverAssetId) => onChanged({ ...kiosk, coverAssetId })} />
                <HubMediaTab projectId={kiosk.id} token={token} active />
            </>),
        },
        {
            key: "analytics", label: t("kioskSections.nav.analytics"), icon: <BarChart3 className="h-4 w-4" />, tile: HUB_TILE.analytics,
            render: () => withError(<HubAnalyticsTab projectId={kiosk.id} token={token} active kiosk={{
                visitsHint: t(`kioskSections.analytics.visits.${kioskAnalyticsScope(kiosk)}`),
                activity: <KioskHubActivity kioskId={kiosk.id} token={token} active />,
            }} />),
        },
        {
            key: "costs", label: t("kioskSections.nav.costs"), icon: <Euro className="h-4 w-4" />, tile: HUB_TILE.costs,
            render: () => withError(<HubCostsTab projectId={kiosk.id} active />),
        },
    ];
    const launch = kioskLaunchHref(kiosk);
    const reach = kioskReach(kiosk);

    return (
        <ProjectHubDialog
            open
            projectId={kiosk.id}
            projectName={kiosk.title}
            onClose={onClose}
            sections={{
                groups: [{ label: t("kioskHub.nav.group"), items }, { label: t("kioskSections.nav.group"), items: projectItems }],
                active: section,
                onSelect: (key) => { setError(null); onSection(key as KioskHubSection); },
                status: reach === "online"
                    ? <span className="text-success">● {t("kioskHub.status.active")} · {kiosk.path}</span>
                    : <span className="text-faint">{t(`kioskHub.status.${reach}`)}</span>,
                actions: (
                    <Button type="button" variant="outline" size="bar" disabled={!launch} className="gap-1.5"
                        title={launch ? t("kioskHub.card.openAsGuest") : t("kioskHub.card.cannotOpen")}
                        onClick={() => { if (launch) window.open(launch, "_blank", "noopener,noreferrer"); }}>
                        <Play className="h-4 w-4" />
                        <span className="hidden sm:inline">{t("kioskHub.card.openAsGuest")}</span>
                    </Button>
                ),
            }}
        />
    );
}
