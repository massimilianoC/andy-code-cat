"use client";

/**
 * Costi e tariffe (new interface, UI_DESIGN_SYSTEM.md §10 phase 5): the cost ledger that the
 * classic overview shows and the cost policy that the classic Platform page shows, in one section.
 * In the classic interface the same two blocks stay where they were; this route is reached from
 * the new sidebar.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { CostLedger } from "@/components/admin-v2/CostLedger";
import { CostPolicyEditor } from "@/components/admin-v2/CostPolicyEditor";
import { getAdminCostDashboard, type AdminCostDashboardDto } from "@/lib/api/cost";
import { getToken } from "@/lib/token-store";

export default function AdminCostsPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const [dashboard, setDashboard] = useState<AdminCostDashboardDto | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!getToken()) { router.replace("/login"); return; }
        getAdminCostDashboard()
            .then(setDashboard)
            .catch((e: unknown) => setError(e instanceof Error ? e.message : t("adminV2.costs.loadFailed")))
            .finally(() => setLoading(false));
    }, [router, t]);

    return (
        <div className="flex max-w-[1400px] flex-col gap-8">
            <AdminHeader title="Costs" description={t("adminV2.sections.costs.hint")} />
            {loading ? <p className="m-0 text-label text-muted-foreground">{t("adminV2.loading")}</p> : null}
            {error ? <p className="m-0 text-label text-destructive">{error}</p> : null}
            {dashboard ? <CostLedger dashboard={dashboard} /> : null}
            {dashboard ? <CostPolicyEditor rates={dashboard.currentRates} /> : null}
        </div>
    );
}
