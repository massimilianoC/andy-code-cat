"use client";

/** The owner's kiosks (docs/specs/KIOSK_MODE.md §5.1): reached from the account menu. */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KioskOwnerPanel } from "@/components/kiosk/KioskOwnerPanel";
import { getToken } from "@/lib/token-store";
import { listProjects, type Project } from "@/lib/api/projects";

export default function KiosksPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const [token, setToken] = useState<string | null>(null);
    const [projects, setProjects] = useState<Project[]>([]);

    useEffect(() => {
        const stored = getToken();
        if (!stored) {
            router.replace("/login");
            return;
        }
        setToken(stored);
        void listProjects(stored).then((response) => setProjects(response.projects)).catch(() => setProjects([]));
    }, [router]);

    if (!token) return null;

    return (
        <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-6 bg-background px-4 py-8 text-foreground">
            <header className="flex items-center gap-3">
                <Button type="button" size="icon-sm" variant="ghost" aria-label={t("kiosk.owner.back")} onClick={() => router.push("/dashboard")}>
                    <ArrowLeft className="h-4 w-4" />
                </Button>
                <div>
                    <h1 className="text-hero font-bold">{t("kiosk.owner.pageTitle")}</h1>
                    <p className="text-body text-muted-strong">{t("kiosk.owner.pageIntro")}</p>
                </div>
            </header>
            <KioskOwnerPanel token={token} projects={projects} />
        </main>
    );
}
