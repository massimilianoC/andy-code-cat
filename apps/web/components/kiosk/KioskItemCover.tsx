"use client";

import type { KioskPublicItemDto } from "@andy-code-cat/contracts";
import { projectCardGradient } from "@/components/dashboard-v2/ProjectCardV2";
import { resolveKioskMediaUrl } from "@/lib/api/kiosks";
import { cn } from "@/lib/utils";

/**
 * A kiosk item's cover, filling its positioned parent: the public cover image, or the project card's
 * gradient with the title's initial. Shared by the Libreria cards and the totem's attract screen.
 */
export function KioskItemCover({ item, className, initialClassName }: {
    item: Pick<KioskPublicItemDto, "projectId" | "title" | "coverUrl">;
    className?: string;
    initialClassName?: string;
}) {
    const cover = resolveKioskMediaUrl(item.coverUrl);
    if (cover) {
        return (
            // eslint-disable-next-line @next/next/no-img-element -- public media of the API origin
            <img src={cover} alt="" loading="lazy" className={cn("pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-top", className)} />
        );
    }
    return (
        <span className={cn("absolute inset-0 flex items-center justify-center bg-gradient-to-br", projectCardGradient(item.projectId), className)}>
            <span className={cn("select-none text-8xl font-bold text-white/40", initialClassName)}>{item.title.charAt(0).toUpperCase()}</span>
        </span>
    );
}
