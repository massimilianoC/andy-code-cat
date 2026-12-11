"use client";

import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Euro, FileSpreadsheet, FileText, Info, Palette, Shield, SlidersHorizontal, UserRound, Wallet } from "lucide-react";
import type { AccountHubDto } from "@andy-code-cat/contracts";
import { Badge } from "@/components/ui/badge";
import { ProjectHubDialog } from "@/components/projectHub/ProjectHubDialog";
import type { HubSection } from "@/components/projectHub/ProjectHub";
import { HubBriefTab } from "@/components/projectHub/HubBriefTab";
import { HUB_TILE } from "@/components/hub-v2/HubSidebar";
import { BrandAssetsManager } from "@/components/brand/BrandAssetsManager";
import { UsageDashboard } from "@/components/dashboard/UsageDashboard";
import { MonthlyCostReports } from "@/components/cost-reports/MonthlyCostReports";
import { ServiceCreditsCard } from "@/components/dashboard-v2/ServiceCreditsCard";
import UserAnalyticsPanel from "@/components/admin/UserAnalyticsPanel";
import { UserCreditsPanel } from "@/components/admin-v2/UserCreditsPanel";
import { getAdminAccount, getMyAccount, revokeAccountSessions, revokeMySessions, updateMyAccount } from "@/lib/api/account";
import { getMyCredits } from "@/lib/api/credits";
import { clearSession } from "@/lib/token-store";
import { accountHubSections, resolveAccountHubSection, type AccountHubSection, type AccountHubTarget } from "@/lib/account/accountHub";
import { AccountHubInfo, AccountHubPreferences, AccountHubProfile, AccountHubSecurity, type AccountSectionProps } from "./AccountHubSections";

const ICONS: Record<AccountHubSection, { icon: ReactNode; tile: string }> = {
    info: { icon: <Info className="h-4 w-4" />, tile: HUB_TILE.info },
    brief: { icon: <FileText className="h-4 w-4" />, tile: HUB_TILE.brief },
    brand: { icon: <Palette className="h-4 w-4" />, tile: HUB_TILE.media },
    costs: { icon: <Euro className="h-4 w-4" />, tile: HUB_TILE.costs },
    reports: { icon: <FileSpreadsheet className="h-4 w-4" />, tile: HUB_TILE.record },
    credits: { icon: <Wallet className="h-4 w-4" />, tile: HUB_TILE.costs },
    profile: { icon: <UserRound className="h-4 w-4" />, tile: HUB_TILE.info },
    security: { icon: <Shield className="h-4 w-4" />, tile: HUB_TILE.settings },
    preferences: { icon: <SlidersHorizontal className="h-4 w-4" />, tile: HUB_TILE.settings },
};

/** What a section's body needs. */
export interface AccountSectionContext extends AccountSectionProps {
    token: string;
    onRevoke: () => Promise<boolean>;
}

/**
 * The body of each section: an existing component given props (the reuse map of
 * ACCOUNT_HUB_AND_PROJECT_TREE.md §5). The owner's panels read `/users/me`; the superadmin's view
 * of another account uses the console's panels for that account.
 */
export function accountSectionBody(section: AccountHubSection, ctx: AccountSectionContext): ReactElement {
    const { account, asSuperadmin, token } = ctx;
    const userId = account.user.id;
    switch (section) {
        case "info": return <AccountHubInfo account={account} asSuperadmin={asSuperadmin} save={ctx.save} />;
        case "brief": return <HubBriefTab scope="account" token={token} active />;
        case "brand": return <BrandAssetsManager scope="user" token={token} allowFileUpload />;
        case "costs": return asSuperadmin ? <UserAnalyticsPanel userId={userId} /> : <UsageDashboard token={token} />;
        case "reports": return <MonthlyCostReports token={token} />;
        case "credits": return asSuperadmin ? <UserCreditsPanel userId={userId} /> : <ServiceCreditsCard token={token} />;
        case "profile": return <AccountHubProfile account={account} asSuperadmin={asSuperadmin} save={ctx.save} />;
        case "security": return <AccountHubSecurity account={account} asSuperadmin={asSuperadmin} token={token} onRevoke={ctx.onRevoke} />;
        case "preferences": return <AccountHubPreferences token={token} />;
    }
}

/**
 * The Account Hub (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §4, AH1): the Project Hub's dialog and
 * sidebar with the account's sections, as the Kiosk Hub is. Every section is an existing component
 * given props: Brief e stile is the Project Hub's (on the account's card), Media e brand the brand
 * manager at account scope, Costi and Fatture e report the dashboard's former Consumi, Crediti the
 * B1 card; Info, Profilo, Sicurezza and Preferenze are the Hub's settings rows.
 *
 * `target.userId` is the superadmin's view of another account: read through the admin routes (403
 * for anyone else, server side), with the superadmin's own panels for costs and credits.
 */
export function AccountHubDialog({ token, target, onSection, onClose }: {
    token: string;
    target: AccountHubTarget;
    onSection: (section: AccountHubSection) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const asSuperadmin = Boolean(target.userId);
    const [account, setAccount] = useState<AccountHubDto | null>(null);
    const [prepaid, setPrepaid] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let live = true;
        setAccount(null);
        setError(null);
        (target.userId ? getAdminAccount(token, target.userId) : getMyAccount(token))
            .then(({ account: loaded }) => { if (live) setAccount(loaded); })
            .catch(() => { if (live) setError(t("accountHub.loadError")); });
        // Crediti di servizio only for a prepaid account, as the dashboard showed them.
        if (!target.userId) {
            getMyCredits(token).then((credits) => { if (live) setPrepaid(credits.mode === "prepaid"); }).catch(() => undefined);
        }
        return () => { live = false; };
    }, [token, target.userId, t]);

    const save = useCallback(async (patch: { name?: string; firstName?: string; lastName?: string }) => {
        try {
            setAccount((await updateMyAccount(token, patch)).account);
            setError(null);
            return true;
        } catch {
            setError(t("hub.saveError"));
            return false;
        }
    }, [token, t]);

    const revoke = useCallback(async () => {
        try {
            if (target.userId) {
                const result = await revokeAccountSessions(token, target.userId);
                // A superadmin who revokes their own account loses this session too: sign in again.
                if (result.reauthRequired) {
                    clearSession();
                    window.location.href = "/login";
                }
                return true;
            }
            await revokeMySessions(token);
            clearSession();
            window.location.href = "/login";
            return true;
        } catch {
            setError(t("accountHub.security.revokeError"));
            return false;
        }
    }, [token, target.userId, t]);

    const groups = accountHubSections(asSuperadmin ? "superadmin" : "owner", { prepaid });
    const active = resolveAccountHubSection(groups, target.section);
    const frame = (body: ReactNode, lead?: string) => (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
            {error ? <p role="alert" className="m-0 rounded-md border border-solid border-destructive bg-destructive/10 px-3 py-2 text-label text-destructive">{error}</p> : null}
            {lead ? <p className="m-0 text-label text-muted-strong">{lead}</p> : null}
            {body}
        </div>
    );
    const render = (section: AccountHubSection): ReactNode => {
        if (!account) return frame(error ? null : <p className="py-8 text-center text-label text-muted-strong">{t("config.loading")}</p>);
        const body = accountSectionBody(section, { account, asSuperadmin, save, token, onRevoke: revoke });
        return frame(body, section === "brand" ? t("accountHub.brand.lead") : undefined);
    };
    const item = (section: AccountHubSection): HubSection => ({
        key: section,
        label: t(`accountHub.nav.${section}`),
        ...ICONS[section],
        render: () => render(section),
    });

    const title = account?.project.name ?? t("accountHub.title");
    return (
        <ProjectHubDialog
            open
            projectId={account?.project.id ?? ""}
            projectName={title}
            onClose={onClose}
            sections={{
                groups: [
                    { label: t("accountHub.nav.space"), items: groups.space.map(item) },
                    { label: t("accountHub.nav.account"), items: groups.account.map(item) },
                ],
                active,
                onSelect: (key) => { setError(null); onSection(key as AccountHubSection); },
                status: account ? <span className="text-faint">{account.user.email}</span> : undefined,
                actions: asSuperadmin ? <Badge variant="accent">{t("accountHub.superadminView")}</Badge> : undefined,
            }}
        />
    );
}
