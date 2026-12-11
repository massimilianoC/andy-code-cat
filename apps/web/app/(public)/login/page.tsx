"use client";

import { Suspense } from "react";
import { LoginPanel } from "@/components/account/LoginPanel";
import { AndyWelcome } from "@/components/account/AndyWelcome";

export default function LoginPage() {
    return (
        <Suspense fallback={null}>
            <div className="py-8">
                <AndyWelcome />
                <LoginPanel />
            </div>
        </Suspense>
    );
}
