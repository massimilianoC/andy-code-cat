"use client";

/** Superadmin: one account's monthly cost report (the API refuses anyone else), printable, in a new tab. */
import { useParams } from "next/navigation";
import { CostReportPage } from "@/components/cost-reports/CostReportPage";
import { AuthGate } from "@/components/shell/AuthGate";

export default function AccountCostReportPage() {
    const params = useParams<{ period: string; userId: string }>();
    return (
        <AuthGate role="superadmin">
            <CostReportPage period={String(params?.period ?? "")} userId={String(params?.userId ?? "")} />
        </AuthGate>
    );
}
