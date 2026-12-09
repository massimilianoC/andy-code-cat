"use client";

/**
 * Superadmin shell (docs/specs/SUPER_ADMIN_SPEC.md, "Information architecture"): the admin pages in
 * the console frame of the interface (UI_DESIGN_SYSTEM.md). Only a signed-in superadmin enters.
 */
import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken, hasRole } from "@/lib/token-store";
import { AdminFrame } from "@/components/admin-v2/AdminFrame";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const [authorized, setAuthorized] = useState(false);

    useEffect(() => {
        const token = getToken();
        if (!token || !hasRole("superadmin")) {
            router.replace("/login");
            return;
        }
        setAuthorized(true);
    }, [router]);

    if (!authorized) return null;

    return (
        <Suspense fallback={null}>
            <AdminFrame>{children}</AdminFrame>
        </Suspense>
    );
}
