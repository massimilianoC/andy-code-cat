"use client";

/**
 * The one client-side sign-in gate of the app pages: nothing of the page is rendered until the
 * stored session token (and, when asked, a role) has been checked; without it the user goes to
 * /login. The page shell therefore never paints for a moment before the redirect.
 *
 * It decides only what is rendered: the API still answers 401 to any call without a valid token,
 * so this is about not showing an empty shell, not about protecting data. Tokens stay where
 * token-store keeps them (moving them to cookies is a separate item).
 */
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getToken, hasRole } from "@/lib/token-store";

export const LOGIN_PATH = "/login";

/** Whether a stored session admits the page: a token, and the role when one is required. */
export function sessionAdmits(token: string | null, role: string | undefined, holdsRole: (role: string) => boolean): boolean {
    if (!token) return false;
    return role === undefined || holdsRole(role);
}

export function AuthGate({ role, children }: { role?: string; children: ReactNode }) {
    const router = useRouter();
    const [admitted, setAdmitted] = useState(false);

    useEffect(() => {
        if (!sessionAdmits(getToken(), role, hasRole)) {
            router.replace(LOGIN_PATH);
            return;
        }
        setAdmitted(true);
    }, [router, role]);

    if (!admitted) return null;
    return <>{children}</>;
}
