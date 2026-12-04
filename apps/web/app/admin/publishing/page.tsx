"use client";

import { useTranslation } from "react-i18next";
import { NotEnforcedNotice } from "@/components/admin/AdminUi";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { GovernanceEditor } from "@/components/admin/governance/GovernanceEditor";

export default function AdminPublishingPage() {
    const { t } = useTranslation();
    return (
        <>
            <AdminHeader
                eyebrow={t("adminPages.config.eyebrow")}
                title={t("adminV2.sections.publishing.title")}
                description={t("adminPages.publishing.description")}
            />
            <div className="mb-5">
                <NotEnforcedNotice label={t("adminPages.publishing.todo")}>
                    {t("adminPages.publishing.notice")}
                </NotEnforcedNotice>
            </div>
            <GovernanceEditor tabs={["analytics", "html", "scripts", "legal"]} scope="publishing" />
        </>
    );
}
