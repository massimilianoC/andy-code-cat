"use client";

import { Suspense } from "react";
import { useTranslation } from "react-i18next";
import { AdminTabs, useTabParam } from "@/components/admin/AdminUi";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { GovernanceEditor } from "@/components/admin/governance/GovernanceEditor";
import { PipelineTasksEditor } from "@/components/admin/prompts/PipelineTasksEditor";

const SECTIONS = ["tasks", "system", "attachments"] as const;
type Section = (typeof SECTIONS)[number];

function PromptsContent() {
    const { t } = useTranslation();
    const [section, setSection] = useTabParam<Section>(SECTIONS, "tasks");
    return (
        <>
            <AdminHeader
                eyebrow={t("adminV2.groups.ai")}
                title={t("adminV2.sections.prompts.title")}
                description={t("adminPages.prompts.description")}
            />
            <AdminTabs<Section>
                tabs={[
                    { id: "tasks", label: t("adminPages.prompts.tabs.tasks") },
                    { id: "system", label: t("adminPages.prompts.tabs.system") },
                    { id: "attachments", label: t("adminPages.prompts.tabs.attachments") },
                ]}
                value={section}
                onChange={setSection}
            />
            {section === "tasks" && <PipelineTasksEditor />}
            {section === "system" && <GovernanceEditor tabs={["prompts"]} scope="prompts" />}
            {section === "attachments" && <GovernanceEditor tabs={["runtime"]} scope="readonly" />}
        </>
    );
}

export default function AdminPromptsPage() {
    return (
        <Suspense fallback={null}>
            <PromptsContent />
        </Suspense>
    );
}
