"use client";

/**
 * Report costi (MONTHLY_BILLING_SPEC.md B1): every account's monthly cost statement, its report and
 * exports, and the e-mail on close. Reached from the Superadmin sidebar, next to Costi e tariffe.
 */
import { AdminCostReports } from "@/components/cost-reports/AdminCostReports";

export default function AdminCostReportsPage() {
    return <AdminCostReports />;
}
