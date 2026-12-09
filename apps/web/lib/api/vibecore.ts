import { call } from "./call";
import type {
    VibeClassifyResponse,
    AttachmentMeta,
    VibePrefillRequest,
    VibePrefillResponse,
    VibeConfigResponse,
    VibeGenerationMode,
    ReadVibeLinksRequest,
    ReadVibeLinksResponse,
} from "@andy-code-cat/contracts";

const PREFILL_WITH_CONTEXT_TIMEOUT_MS = 10 * 60 * 1000;

export interface VibeClassifyInput {
    prompt: string;
    attachmentMeta?: AttachmentMeta[];
    generationMode?: VibeGenerationMode;
    provider?: string;
    model?: string;
    /** BCP-47 UI language from the client (e.g. "it", "en"). */
    uiLanguage?: string;
}

export function classifyVibeIntent(
    token: string,
    input: VibeClassifyInput,
): Promise<VibeClassifyResponse> {
    return call<VibeClassifyResponse>("POST", "/v1/vibecore/classify", input, {
        Authorization: `Bearer ${token}`,
    });
}

export function prefillGuidedDraft(
    token: string,
    input: VibePrefillRequest,
): Promise<VibePrefillResponse> {
    return call<VibePrefillResponse>("POST", "/v1/vibecore/prefill", input, {
        Authorization: `Bearer ${token}`,
    }, false, PREFILL_WITH_CONTEXT_TIMEOUT_MS);
}

/** Bound of the interactive reading on the server (45 s), plus the round trip. */
const READ_LINKS_TIMEOUT_MS = 60 * 1000;

/** The "reading the links" step of Vibe: the server finds the prompt's links and reads them. */
export function readVibeLinks(token: string, input: ReadVibeLinksRequest): Promise<ReadVibeLinksResponse> {
    return call<ReadVibeLinksResponse>("POST", "/v1/vibecore/read-links", input, {
        Authorization: `Bearer ${token}`,
    }, false, READ_LINKS_TIMEOUT_MS);
}

export function getVibeConfig(token: string, projectId?: string): Promise<VibeConfigResponse> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    return call<VibeConfigResponse>("GET", `/v1/vibecore/config${query}`, undefined, {
        Authorization: `Bearer ${token}`,
    });
}

