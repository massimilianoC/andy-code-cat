"use client";

import type { Project } from "@/lib/api/projects";
import { useProjectPreview } from "@/components/dashboard-v2/useProjectPreview";
import { cn } from "@/lib/utils";

/**
 * A project's picture in the kiosk screens (card collage, shelf rows, approval queue): the same
 * sources as the project card (featured image, then the version's screenshot), else its initial.
 */
export function KioskProjectThumb({ project, className }: { project: Project; className?: string }) {
    const { imageUrl } = useProjectPreview(project);
    return (
        <span className={cn("relative block overflow-hidden bg-gradient-to-br from-section-media/60 to-section-arcade/60", className)}>
            {imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- a blob or data URL of the owner's own preview
                <img src={imageUrl} alt="" aria-hidden className="pointer-events-none h-full w-full select-none object-cover object-top" />
            ) : (
                <span aria-hidden className="absolute inset-0 flex items-center justify-center text-title font-bold text-white/50">
                    {project.name.charAt(0).toUpperCase()}
                </span>
            )}
        </span>
    );
}
