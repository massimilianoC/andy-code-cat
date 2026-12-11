"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "@/lib/token-store";
import { LoginPanel } from "@/components/account/LoginPanel";
import { AndyWelcome } from "@/components/account/AndyWelcome";

/**
 * The home opens straight on sign-in, with Andy above it. A signed-in visitor goes to the
 * dashboard; nothing is drawn until that check is done, so the form never flashes for them.
 */
export default function HomePage() {
    const router = useRouter();
    const [anonymous, setAnonymous] = useState(false);

    useEffect(() => {
        if (getToken()) router.replace("/dashboard");
        else setAnonymous(true);
    }, [router]);

    if (!anonymous) return null;
    return (
        <Suspense fallback={null}>
            <div className="py-8">
                <AndyWelcome />
                <LoginPanel />
            </div>
        </Suspense>
    );
}
