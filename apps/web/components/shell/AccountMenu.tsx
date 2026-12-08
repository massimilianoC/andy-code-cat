"use client";

import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { Check, CircleUser, Gauge, Languages, LogOut, MonitorPlay, Palette, Shield, SlidersHorizontal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUiBeta } from "@/lib/uiBeta";

interface AccountMenuProps {
    canAccessSuperadmin: boolean;
    onOpenBrand?: () => void;
    onOpenUsage?: () => void;
    onLogout: () => void;
    guardNavigation?: (go: () => void) => void;
}

const LANGS = ["it", "en"] as const;

/**
 * Everything that is about the person rather than a project: language, brand identity, style
 * preferences, consumption, superadmin, the new-interface switch, logout. One place, one menu.
 */
export function AccountMenu({ canAccessSuperadmin, onOpenBrand, onOpenUsage, onLogout, guardNavigation }: AccountMenuProps) {
    const { t, i18n } = useTranslation();
    const router = useRouter();
    const go = (href: string) => (guardNavigation ? guardNavigation(() => router.push(href)) : router.push(href));
    const [beta, setBeta] = useUiBeta();
    const lang = i18n.language?.split("-")[0] ?? "it";

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="rounded-full bg-transparent text-muted-strong"
                    aria-label={t("shell.account.open")}
                >
                    <CircleUser className="h-5 w-5" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 p-1.5 text-label">
                <DropdownMenuLabel className="text-caption font-medium uppercase tracking-wide text-faint">
                    {t("shell.account.title")}
                </DropdownMenuLabel>
                {onOpenUsage ? (
                    <DropdownMenuItem className="gap-2 text-label" onSelect={onOpenUsage}>
                        <Gauge className="h-4 w-4 text-faint" />
                        {t("shell.account.usage")}
                    </DropdownMenuItem>
                ) : null}
                {onOpenBrand ? (
                    <DropdownMenuItem className="gap-2 text-label" onSelect={onOpenBrand}>
                        <Palette className="h-4 w-4 text-faint" />
                        {t("shell.account.brand")}
                    </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem className="gap-2 text-label" onSelect={() => go("/onboarding?edit=1")}>
                    <SlidersHorizontal className="h-4 w-4 text-faint" />
                    {t("dashboard.stylePrefs")}
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2 text-label" onSelect={() => go("/dashboard/kiosks")}>
                    <MonitorPlay className="h-4 w-4 text-faint" />
                    {t("shell.account.kiosks")}
                </DropdownMenuItem>
                <div className="flex items-center gap-2 px-2 py-1.5">
                    <Languages className="h-4 w-4 text-faint" />
                    <span className="flex-1">{t("shell.account.language")}</span>
                    {LANGS.map((code) => (
                        <Button
                            key={code}
                            type="button"
                            size="xs"
                            variant={lang === code ? "secondary" : "ghost"}
                            className={lang === code ? "uppercase" : "bg-transparent uppercase"}
                            aria-pressed={lang === code}
                            onClick={() => void i18n.changeLanguage(code)}
                        >
                            {code}
                        </Button>
                    ))}
                </div>
                {canAccessSuperadmin ? (
                    <DropdownMenuItem className="gap-2 text-label" onSelect={() => go("/admin")}>
                        <Shield className="h-4 w-4 text-faint" />
                        {t("dashboard.superadmin")}
                    </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    className="gap-2 text-label"
                    onSelect={(event) => {
                        event.preventDefault();
                        setBeta(!beta);
                    }}
                >
                    <Sparkles className="h-4 w-4 text-faint" />
                    <span className="flex-1">{t("shell.account.newUi")}</span>
                    {beta ? <Check className="h-4 w-4 text-primary" /> : null}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2 text-label text-destructive" onSelect={onLogout}>
                    <LogOut className="h-4 w-4" />
                    {t("dashboard.logout")}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
