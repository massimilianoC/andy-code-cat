import { useEffect, useState } from "react";
import { collectionsOf, type AndyDataRuntimeConfig } from "@andy-code-cat/contracts";
import { getSiteDataPreview, type PreviewSnapshot } from "../../../../lib/api";

export interface SiteDataPreviewState {
    /** Pass to buildPreviewDoc: the records inline. Undefined while there is nothing to add. */
    data: AndyDataRuntimeConfig | null | undefined;
    /** Collections shown with the version's example records: not approved yet. */
    exampleCollections: string[];
    /** The preview data could not be read: lists in the preview say "not available". */
    error: string | null;
}

/**
 * The data a version's lists read in the workspace preview (D3b §8.7): the project's records for
 * the collections that exist (drafts included, marked), the version's examples for the others.
 * Read when the previewed version changes; nothing is fetched for a version without collections.
 */
export function useSiteDataPreview(token: string | null, projectId: string, snapshot: PreviewSnapshot | null | undefined): SiteDataPreviewState {
    const [state, setState] = useState<SiteDataPreviewState>({ data: undefined, exampleCollections: [], error: null });
    const snapshotId = snapshot?.id ?? null;
    const declares = collectionsOf(snapshot?.serviceManifest).length > 0;

    useEffect(() => {
        if (!token || !snapshotId || !declares) {
            setState({ data: undefined, exampleCollections: [], error: null });
            return;
        }
        let cancelled = false;
        getSiteDataPreview(token, projectId, snapshotId)
            .then(({ data }) => {
                if (cancelled) return;
                const examples = data?.dataset
                    ? Object.entries(data.dataset.collections).filter(([, collection]) => collection.source === "seed").map(([id]) => id)
                    : [];
                setState({ data, exampleCollections: examples, error: null });
            })
            .catch((error: unknown) => {
                if (cancelled) return;
                setState({ data: undefined, exampleCollections: [], error: error instanceof Error ? error.message : String(error) });
            });
        return () => { cancelled = true; };
    }, [token, projectId, snapshotId, declares]);

    return state;
}
