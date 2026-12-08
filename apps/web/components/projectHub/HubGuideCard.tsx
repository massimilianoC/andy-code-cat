"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Compass } from "lucide-react";
import { ApiError } from "@/lib/api/call";
import { listProjects, updateProject, type Project } from "@/lib/api/projects";
import { guideCandidates, guideChildren } from "@/lib/projectGuide";
import { HubCard } from "./HubCard";

interface HubGuideCardProps {
    projectId: string;
    token: string;
    active: boolean;
}

const KNOWN_ERRORS = new Set(["GUIDE_NOT_FOUND", "GUIDE_NESTED", "GUIDE_INVALID"]);

/**
 * "Progetto guida" (docs/specs/KIOSK_MODE.md §9.1): another live project of the owner whose brief,
 * style and brand this one inherits, or none. A project that is itself a guide gets none (one level).
 */
export function HubGuideCard({ projectId, token, active }: HubGuideCardProps) {
    const { t } = useTranslation();
    const [projects, setProjects] = useState<Project[] | null>(null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        listProjects(token)
            .then(({ projects: all }) => { if (live) setProjects(all); })
            .catch(() => { if (live) setProjects(null); });
        return () => { live = false; };
    }, [active, token, projectId]);

    if (!projects) return null;
    const self = projects.find((project) => project.id === projectId);
    if (!self) return null;
    const children = guideChildren(projects, projectId);
    const candidates = guideCandidates(projects, projectId);
    const current = self.parentProjectId ?? "";
    const currentMissing = Boolean(current) && !candidates.some((project) => project.id === current);

    const choose = async (value: string) => {
        setSaving(true);
        setMessage(null);
        try {
            const { project: updated } = await updateProject(token, projectId, { parentProjectId: value || null });
            setProjects((list) => list?.map((project) => (project.id === projectId ? updated : project)) ?? list);
            setMessage(t("hub.saved"));
        } catch (error) {
            const code = error instanceof ApiError ? error.code : undefined;
            setMessage(code && KNOWN_ERRORS.has(code)
                ? t(`hub.guide.error.${code}`)
                : error instanceof Error && error.message ? error.message : t("hub.saveError"));
        } finally {
            setSaving(false);
        }
    };

    return (
        <HubCard id="hub-info-guide" title={t("hub.guide.title")} icon={<Compass className="w-4 h-4" />} description={t("hub.guide.hint")}>
            {children.length > 0 ? (
                <p className="text-sm text-foreground">{t("hub.guide.isGuideOf", { count: children.length })}</p>
            ) : (
                <div className="space-y-1.5">
                    <label htmlFor="hub-guide-select" className="text-xs text-muted-foreground">{t("hub.guide.label")}</label>
                    <select
                        id="hub-guide-select"
                        className="w-full h-9 text-sm bg-background border border-input rounded-md px-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        value={current}
                        disabled={saving}
                        onChange={(event) => void choose(event.target.value)}
                    >
                        <option value="">{t("hub.guide.none")}</option>
                        {currentMissing ? <option value={current}>{t("hub.guide.missing")}</option> : null}
                        {candidates.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                    </select>
                </div>
            )}
            <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
        </HubCard>
    );
}
