"use client";

import React from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ProjectHub, type HubContent, type HubProjectFacts } from "./ProjectHub";
import type { HubLocation } from "./projectHubNav";
import { HubDirtyScope, useHubDirtyRegistry } from "@/components/hub-v2/hubDirty";
import { HubUnsavedDialog } from "@/components/hub-v2/HubUnsavedDialog";

type ProjectHubDialogProps = {
    open: boolean;
    projectId: string;
    projectName: string;
    onClose: () => void;
    onRename?: (name: string) => void;
    onCoverChanged?: (coverAssetId: string | undefined) => void;
    facts?: HubProjectFacts;
    briefGuideQuestions?: string[];
    onExportZip?: () => void;
    onAssetsChanged?: () => void;
    /** "sidebar" in the new interface (always, when the sections are given). */
    layout?: "tabs" | "sidebar";
} & HubContent;

/**
 * The Project Hub as a large dialog — from the library and, since 2026-12-01, from the workspace
 * too (owner: the inline tab complicated the workspace). Title and tabs share one bar. With
 * `sections` it is another Hub on the same frame: the Kiosk Hub (KIOSK_MODE.md §12.1.4).
 */
export function ProjectHubDialog(props: ProjectHubDialogProps) {
    const { open, projectId, projectName, onClose, sections, location, onNavigate, ...rest } = props;
    const layout = sections ? "sidebar" : props.layout ?? "tabs";
    // The new interface asks before closing or switching section with unsaved input (§7); the
    // classic layout keeps its behaviour.
    const guarded = layout === "sidebar";
    const dirtyState = useHubDirtyRegistry();
    const close = () => (guarded ? dirtyState.api.guard(onClose) : onClose());
    const content: HubContent = sections
        ? { sections: { ...sections, onSelect: (key: string) => (key === sections.active ? undefined : dirtyState.api.guard(() => sections.onSelect(key))) } }
        : {
            location: location!,
            onNavigate: (next: HubLocation) => {
                if (!guarded || (next.tab === location!.tab && next.sub === location!.sub)) onNavigate!(next);
                else dirtyState.api.guard(() => onNavigate!(next));
            },
        };
    const hub = (
        <ProjectHub
            {...rest}
            {...content}
            projectId={projectId}
            active
            title={projectName}
            projectName={projectName}
            className="flex-1"
            layout={layout}
        />
    );
    return (
        <Dialog open={open} onOpenChange={(value) => !value && close()}>
            <DialogContent className={layout === "sidebar" ? "w-[min(1260px,calc(100vw-2rem))] max-w-none gap-0 overflow-hidden rounded-xl border border-solid border-border-strong bg-background p-0 shadow-2xl" : "max-w-[min(96vw,90rem)] w-[calc(100vw-2rem)] p-0 overflow-hidden rounded-2xl border border-primary/50 bg-background shadow-[0_0_0_1px_rgba(99,102,241,0.35),0_0_60px_-10px_rgba(99,102,241,0.65),0_24px_80px_-20px_rgba(0,0,0,0.8)]"}>
                <DialogTitle className="sr-only">{projectName}</DialogTitle>
                {open ? (
                    <div className={layout === "sidebar" ? "flex h-[min(860px,calc(100dvh-3rem))] min-w-0 flex-col" : "flex flex-col h-[88vh]"}>
                        {guarded ? <HubDirtyScope state={dirtyState}>{hub}</HubDirtyScope> : hub}
                    </div>
                ) : null}
                {guarded ? <HubUnsavedDialog state={dirtyState} /> : null}
            </DialogContent>
        </Dialog>
    );
}
