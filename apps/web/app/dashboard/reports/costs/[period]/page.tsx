"use client";

/** The signed-in account's monthly cost report (MONTHLY_BILLING_SPEC.md B1), printable, opened in a new tab. */
import { useParams } from "next/navigation";
import { CostReportPage } from "@/components/cost-reports/CostReportPage";
import { AuthGate } from "@/components/shell/AuthGate";

export default function MyCostReportPage() {
    const params = useParams<{ period: string }>();
    return (
        <AuthGate>
            <CostReportPage period={String(params?.period ?? "")} />
        </AuthGate>
    );
}
