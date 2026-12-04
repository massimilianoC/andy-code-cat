"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { getToken } from "@/lib/token-store";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandAssetsManager } from "@/components/brand/BrandAssetsManager";

export default function AdminBrandPage() {
    const { t } = useTranslation();
    const [token, setToken] = useState<string | null>(null);

    useEffect(() => {
        setToken(getToken());
    }, []);

    if (!token) return null;

    return (
        <div className="max-w-3xl">
            <AdminHeader
                eyebrow={t("adminPages.config.eyebrow")}
                title={t("adminV2.sections.brand.title")}
                description={<>{t("adminPages.brand.descBefore")} <strong>{t("adminPages.brand.mustUse")}</strong> {t("adminPages.brand.descAfter")}</>}
            />

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">{t("adminPages.brand.assets.title")}</CardTitle>
                    <CardDescription className="text-xs">
                        {t("adminPages.brand.assets.desc")}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <BrandAssetsManager scope="platform" token={token} allowFileUpload={true} />
                </CardContent>
            </Card>
        </div>
    );
}
