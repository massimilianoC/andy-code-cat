"use client";

import { useEffect, useRef, useState } from "react";
import type { Project } from "@/lib/api";
import { downloadProjectAssetDataUrl } from "@/lib/api/assets";
import { getPromptExcerpt, getSnapCount, getThumbnail } from "@/lib/thumbnail";
import { fetchThumbnailBlobUrl } from "@/components/ProjectCard";

/**
 * What a project card shows as its picture, in order of preference: the featured image chosen in
 * the Project Hub, the server screenshot of the active version, the legacy HTML thumbnail kept in
 * this browser, nothing (the card then draws a gradient with the initial). Also the locally kept
 * prompt excerpt and version count. Same sources as the classic ProjectCard.
 */
export function useProjectPreview(project: Project) {
    const [coverUrl, setCoverUrl] = useState<string | null>(null);
    const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
    const [legacyHtml, setLegacyHtml] = useState<string | null>(null);
    const [promptExcerpt, setPromptExcerpt] = useState<string | null>(null);
    const [snapCount, setSnapCount] = useState(0);
    const blobUrlRef = useRef<string | null>(null);

    useEffect(() => {
        setLegacyHtml(getThumbnail(project.id));
        setPromptExcerpt(getPromptExcerpt(project.id));
        setSnapCount(getSnapCount(project.id));
    }, [project.id]);

    useEffect(() => {
        setCoverUrl(null);
        if (!project.coverAssetId) return;
        let cancelled = false;
        downloadProjectAssetDataUrl("", project.id, project.coverAssetId)
            .then((url) => { if (!cancelled) setCoverUrl(url); })
            .catch(() => { /* asset gone or not ready: the screenshot stays */ });
        return () => { cancelled = true; };
    }, [project.id, project.coverAssetId]);

    useEffect(() => {
        if (!project.activeThumbnailSnapshotId) return;
        let cancelled = false;
        fetchThumbnailBlobUrl(project.id, project.activeThumbnailSnapshotId).then((url) => {
            if (cancelled || !url) return;
            if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
            blobUrlRef.current = url;
            setScreenshotUrl(url);
        });
        return () => { cancelled = true; };
    }, [project.id, project.activeThumbnailSnapshotId]);

    useEffect(() => () => {
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
    }, []);

    return { imageUrl: coverUrl ?? screenshotUrl, legacyHtml, promptExcerpt, snapCount };
}
