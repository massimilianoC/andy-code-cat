"use client";

import React from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ProjectHub, type HubProjectFacts } from "./ProjectHub";
import type { HubLocation } from "./projectHubNav";

interface ProjectHubDialogProps {
    open: boolean;
    projectId: string;
    projectName: string;
    location: HubLocation;
    onNavigate: (location: HubLocation) => void;
    onClose: () => void;
    onRename?: (name: string) => void;
    onCoverChanged?: (coverAssetId: string | undefined) => void;
    facts?: HubProjectFacts;
    briefGuideQuestions?: string[];
    onExportZip?: () => void;
    onAssetsChanged?: () => void;
}

/**
 * The Project Hub as a large dialog — from the library and, since 2026-12-01, from the workspace
 * too (owner: the inline tab complicated the workspace). Title and tabs share one bar.
 */
export function ProjectHubDialog({ open, projectId, projectName, location, onNavigate, onClose, ...rest }: ProjectHubDialogProps) {
    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="max-w-[min(96vw,90rem)] w-[calc(100vw-2rem)] p-0 overflow-hidden rounded-2xl border border-primary/50 bg-background shadow-[0_0_0_1px_rgba(99,102,241,0.35),0_0_60px_-10px_rgba(99,102,241,0.65),0_24px_80px_-20px_rgba(0,0,0,0.8)]">
                <DialogTitle className="sr-only">{projectName}</DialogTitle>
                {open ? (
                    <div className="flex flex-col h-[88vh]">
                        <ProjectHub
                            projectId={projectId}
                            active
                            title={projectName}
                            location={location}
                            onNavigate={onNavigate}
                            projectName={projectName}
                            className="flex-1"
                            {...rest}
                        />
                    </div>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
