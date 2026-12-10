"use client";

/**
 * Superadmin shell (docs/specs/SUPER_ADMIN_SPEC.md, "Information architecture"): the admin pages in
 * the console frame of the interface (UI_DESIGN_SYSTEM.md). Only a signed-in superadmin enters:
 * the shared AuthGate renders nothing until that is checked, so no admin page needs its own check.
 */
import { Suspense } from "react";
import { AuthGate } from "@/components/shell/AuthGate";
import { AdminFrame } from "@/components/admin-v2/AdminFrame";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
    return (
        <AuthGate role="superadmin">
            <Suspense fallback={null}>
                <AdminFrame>{children}</AdminFrame>
            </Suspense>
        </AuthGate>
    );
}
