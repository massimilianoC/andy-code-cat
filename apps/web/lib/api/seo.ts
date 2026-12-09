import type { SiteSeoViewDto, UpdateProjectSeoInput } from "@andy-code-cat/contracts";
import { call } from "./call";

/** SEO of the project's published site (docs/specs/SEO_PUBLISHED_SITES.md): every tag, the overrides. */
export function getProjectSeo(token: string, projectId: string) {
    return call<SiteSeoViewDto>("GET", `/v1/projects/${projectId}/seo`, undefined, {
        Authorization: `Bearer ${token}`,
        "x-project-id": projectId,
    });
}

/** The owner's overrides (null clears one); the live head is re-rendered. */
export function setProjectSeo(token: string, projectId: string, input: UpdateProjectSeoInput) {
    return call<SiteSeoViewDto & { metadataRendered: boolean | null }>("PUT", `/v1/projects/${projectId}/seo`, input, {
        Authorization: `Bearer ${token}`,
        "x-project-id": projectId,
    });
}

/** "Update published metadata": the live head re-rendered from the same version. */
export function rerenderProjectSeo(token: string, projectId: string) {
    return call<SiteSeoViewDto>("POST", `/v1/projects/${projectId}/seo/rerender`, undefined, {
        Authorization: `Bearer ${token}`,
        "x-project-id": projectId,
    });
}
