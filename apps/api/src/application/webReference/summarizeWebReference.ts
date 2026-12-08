/**
 * The card of a stored reading (docs/specs/WEB_REFERENCE_MODULE.md §7): what was extracted, compact,
 * for the Vibe composer and the Project Hub. Pure. Every value comes from stored tokens that already
 * went through the module's allow-lists; the client renders them as text.
 */
import type { WebReferenceSummaryDto } from "@andy-code-cat/contracts";
import type { ProjectAssetWebReference } from "../../domain/entities/ProjectAsset";

export function summarizeWebReference(reading: ProjectAssetWebReference): WebReferenceSummaryDto {
    const tokens = reading.result.tokens;
    const readAt = new Date(reading.readAt);
    return {
        status: reading.status,
        reason: reading.reason,
        readAt: Number.isNaN(readAt.getTime()) ? new Date(0).toISOString() : readAt.toISOString(),
        tokenSource: tokens ? tokens.source ?? "rendered" : null,
        theme: tokens?.theme ?? null,
        palette: tokens
            ? { background: tokens.palette.background, text: tokens.palette.text, accents: tokens.palette.accents.slice(0, 3) }
            : null,
        fonts: tokens
            ? { heading: tokens.typography.heading?.family ?? null, body: tokens.typography.body?.family ?? null }
            : null,
        corners: tokens?.shape.corners ?? null,
        density: tokens?.spacing.density ?? null,
        cssVariables: tokens ? tokens.cssVariables.slice(0, 4) : [],
        hasScreenshot: Boolean(reading.screenshots?.desktop),
    };
}
