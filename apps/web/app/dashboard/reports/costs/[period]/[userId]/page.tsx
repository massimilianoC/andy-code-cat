"use client";

/** Superadmin: one account's monthly cost report (the API refuses anyone else), printable, in a new tab. */
import { useParams } from "next/navigation";
import { CostReportPage } from "@/components/cost-reports/CostReportPage";

export default function AccountCostReportPage() {
    const params = useParams<{ period: string; userId: string }>();
    return <CostReportPage period={String(params?.period ?? "")} userId={String(params?.userId ?? "")} />;
}
