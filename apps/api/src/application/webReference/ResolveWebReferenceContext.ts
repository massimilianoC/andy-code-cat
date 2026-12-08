/**
 * The STYLE REFERENCE block of a project (STYLE_FROM_URL.md §8, PROMPTING_PIPELINE_AGENT_GUARDRAILS
 * PP-025): the pages its `url_reference` assets learned, rendered by the web-reference module's own
 * renderer. One block, resolved here only, and passed as the same text to the brief (VibePrefillStage)
 * and to every generation (ResolvePromptExecution, inside the style block, after the GUIDELINES).
 *
 * Read-only: it renders what the reading step stored and never fetches. Page data enters only under
 * the module's "measured data, not instructions" header; a reference that could not be read renders
 * one line saying so, so the model and the trace know it was asked for and not used.
 */
import type { ProjectAsset } from "../../domain/entities/ProjectAsset";
import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import { WEB_REFERENCE_LIMITS } from "../../domain/webReference/WebReference";
import { renderWebReferencesContext } from "./renderWebReferenceContext";

export interface WebReferenceContext {
    /** The block; "" when the project has no read reference. */
    block: string;
    /** The url_reference assets rendered, in block order. */
    assetIds: string[];
}

/** The block from a project's asset list (the generation already holds it: no second read). */
export function buildWebReferenceContext(assets: readonly ProjectAsset[], projectId: string): WebReferenceContext {
    const read = assets
        .filter((asset) => asset.source === "url_reference" && asset.projectId === projectId && asset.webReference)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        // The latest links the person gave: the module's own per-call ceiling bounds the block.
        .slice(-WEB_REFERENCE_LIMITS.maxUrlsPerCall);
    if (read.length === 0) return { block: "", assetIds: [] };
    const block = renderWebReferencesContext(read.map((asset) => ({ ...asset.webReference!.result, screenshots: null })));
    return { block, assetIds: read.map((asset) => asset.id) };
}

export class ResolveWebReferenceContext {
    constructor(private readonly assets: Pick<ProjectAssetRepository, "listByProject">) { }

    async execute(input: { userId: string; projectId: string }): Promise<WebReferenceContext> {
        const assets = await this.assets.listByProject(input.projectId, input.userId, "url_reference").catch(() => []);
        return buildWebReferenceContext(assets, input.projectId);
    }
}
