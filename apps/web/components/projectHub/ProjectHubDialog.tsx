"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Project } from "@/lib/api/projects";
import { ProjectHub } from "./ProjectHub";
import type { HubLocation } from "./projectHubNav";

interface ProjectHubDialogProps {
    project: Project | null;
    initialLocation?: HubLocation;
    onClose: () => void;
    onRename?: (projectId: string, name: string) => void;
    onCoverChanged?: (projectId: string, coverAssetId: string | undefined) => void;
}

/** The Project Hub from the library: a large dialog over the project list (PROJECT_HUB_SPEC.md §1.2). */
export function ProjectHubDialog({ project, initialLocation, onClose, onRename, onCoverChanged }: ProjectHubDialogProps) {
    const { t } = useTranslation();
    const [location, setLocation] = useState<HubLocation>(initialLocation ?? { tab: "info" });

    useEffect(() => {
        if (project) setLocation(initialLocation ?? { tab: "info" });
    }, [project, initialLocation]);

    return (
        <Dialog open={project !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-[min(96vw,90rem)] w-[calc(100vw-2rem)] p-0 overflow-hidden rounded-2xl border border-primary/50 bg-background shadow-[0_0_0_1px_rgba(99,102,241,0.35),0_0_60px_-10px_rgba(99,102,241,0.65),0_24px_80px_-20px_rgba(0,0,0,0.8)]">
                {project ? (
                    <div className="flex flex-col h-[90vh]">
                        <DialogHeader className="px-6 pt-5 pb-3 shrink-0 bg-gradient-to-r from-primary/15 via-transparent to-transparent border-b border-border">
                            <DialogTitle className="text-lg">{project.name}</DialogTitle>
                            <DialogDescription>{t("hub.dialogDescription")}</DialogDescription>
                        </DialogHeader>
                        <ProjectHub
                            projectId={project.id}
                            active
                            location={location}
                            onNavigate={setLocation}
                            projectName={project.name}
                            onRename={(name) => onRename?.(project.id, name)}
                            onCoverChanged={(coverAssetId) => onCoverChanged?.(project.id, coverAssetId)}
                            facts={{
                                publishedUrl: project.publishedUrl,
                                totalCostEur: project.totalCostEur,
                                thumbnailSnapshotId: project.activeThumbnailSnapshotId,
                            }}
                            className="flex-1"
                        />
                    </div>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
