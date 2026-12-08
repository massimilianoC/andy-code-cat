/**
 * The Vibe link-reading step (STYLE_FROM_URL.md §8, U2) with an in-memory asset store, a fake reader
 * and an in-memory storage: what is read, what is stored, reuse, the daily limit, aborts.
 */
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import type { ProjectAsset, ProjectAssetWebReference } from "../../../domain/entities/ProjectAsset";
import type { WebReferenceResult } from "../../../domain/webReference/WebReference";
import { deriveStyleTokens } from "../styleTokens";
import { ABORTED_REASON, CAPTURE_UNAVAILABLE_REASON, JAVASCRIPT_SHELL_REASON, type ReadWebReferenceInput } from "../ReadWebReference";
import { DAILY_LIMIT_REASON, ReadProjectWebReferences, WEB_REFERENCE_REUSE_MS } from "../ReadProjectWebReferences";
import { buildWebReferenceContext } from "../ResolveWebReferenceContext";
import { extractionFixture } from "./webReferenceFixtures";

const USER = "user-1";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

function readyResult(url: string): WebReferenceResult {
    const extraction = extractionFixture();
    return {
        url, finalUrl: url, host: new URL(url).hostname, status: "ready", reason: null, meta: extraction.meta,
        tokens: deriveStyleTokens(extraction), outline: extraction.outline, landmarks: extraction.landmarks, tone: null,
        textSample: extraction.textSample, images: [], logoCandidates: [],
        screenshots: { desktop: JPEG, desktopFullPage: JPEG, mobile: JPEG },
        trace: { startedAt: "", durationMs: 1, staticFetch: null, capture: null },
    };
}

function failedResult(url: string, status: WebReferenceResult["status"], reason: string): WebReferenceResult {
    return { ...readyResult(url), status, reason, tokens: null, outline: [], screenshots: null, meta: null, textSample: "" };
}

function setup(options: { reader?: (input: ReadWebReferenceInput) => Promise<WebReferenceResult[]>; dailyLimit?: number } = {}) {
    let clock = Date.parse("2026-12-08T10:00:00Z");
    let seq = 0;
    const assets: ProjectAsset[] = [];
    const files = new Map<string, Buffer>();
    const readerCalls: string[][] = [];
    const repo = {
        listByProject: async (projectId: string, userId: string, source?: string) =>
            assets.filter((a) => a.userId === userId && a.projectId === projectId && (!source || a.source === source)),
        saveWebReference: async (id: string, projectId: string, userId: string, webReference: ProjectAssetWebReference) => {
            const asset = assets.find((a) => a.id === id && a.projectId === projectId && a.userId === userId);
            if (asset) asset.webReference = webReference;
            return asset ?? null;
        },
        findLatestWebReading: async (userId: string, url: string, since: Date, excludeId?: string) =>
            assets.filter((a) => a.userId === userId && a.externalUrl === url && a.id !== excludeId
                && a.webReference?.fetched && a.webReference.readAt.getTime() >= since.getTime())
                .sort((a, b) => b.webReference!.readAt.getTime() - a.webReference!.readAt.getTime())[0] ?? null,
        countWebReadingsSince: async (userId: string, since: Date) =>
            assets.filter((a) => a.userId === userId && a.webReference?.fetched && a.webReference.readAt.getTime() >= since.getTime()).length,
    };
    const addUrlReference = {
        execute: async (input: { projectId: string; userId: string; rawData: unknown }) => {
            const data = input.rawData as { url: string; styleRole: ProjectAsset["styleRole"] };
            const asset: ProjectAsset = {
                id: `asset-${++seq}`, projectId: input.projectId, userId: input.userId, scope: "project",
                originalName: new URL(data.url).hostname, storedFilename: "", mimeType: "text/uri-list", fileSize: 0,
                source: "url_reference", styleRole: data.styleRole, externalUrl: data.url, createdAt: new Date(clock + seq),
            };
            assets.push(asset);
            return asset;
        },
    };
    const storage = {
        uploadFilePath: (userId: string, projectId: string, name: string) => `${userId}/${projectId}/${name}`,
        saveUpload: async (userId: string, projectId: string, name: string, buffer: Buffer) => { files.set(`${userId}/${projectId}/${name}`, buffer); return name; },
        createReadStream: async (path: string) => {
            const buffer = files.get(path);
            if (!buffer) throw new Error(`ENOENT ${path}`);
            return Readable.from([buffer]);
        },
    };
    const reader = {
        execute: async (input: ReadWebReferenceInput) => {
            readerCalls.push(input.urls);
            const results = await (options.reader ?? (async (i) => i.urls.map(readyResult)))(input);
            results.forEach((result, index) => input.onProgress?.(result, index));
            return results;
        },
    };
    const useCase = new ReadProjectWebReferences({ assets: repo, addUrlReference, storage, reader, now: () => clock, dailyLimit: options.dailyLimit });
    return { useCase, assets, files, readerCalls, advance: (ms: number) => { clock += ms; } };
}

describe("ReadProjectWebReferences — the Vibe link-reading step", () => {
    it("a prompt without links does nothing", async () => {
        const { useCase, assets, readerCalls } = setup();
        expect(await useCase.execute({ userId: USER, projectId: "p1", prompt: "Un sito per un forno" })).toEqual({ references: [], ignoredUrls: [] });
        expect(assets).toEqual([]);
        expect(readerCalls).toEqual([]);
    });

    it("reads the links once, stores the result and the screenshots on url_reference assets", async () => {
        const { useCase, assets, files, readerCalls } = setup();
        const { references } = await useCase.execute({ userId: USER, projectId: "p1", prompt: "Come https://studio.example/ e https://bar.example/menu." });
        expect(readerCalls).toEqual([["https://studio.example/", "https://bar.example/menu"]]);
        expect(references.map((r) => [r.url, r.status, r.source])).toEqual([
            ["https://studio.example/", "ready", "read"],
            ["https://bar.example/menu", "ready", "read"],
        ]);
        expect(assets).toHaveLength(2);
        const [first] = assets;
        expect(first).toMatchObject({ source: "url_reference", styleRole: "inspiration", externalUrl: "https://studio.example/" });
        expect(first!.webReference).toMatchObject({ status: "ready", fetched: true });
        expect(first!.webReference!.result).not.toHaveProperty("screenshots");
        expect(first!.webReference!.result.tokens?.palette.background).toBe("#ffffff");
        expect(Object.keys(first!.webReference!.screenshots).sort()).toEqual(["desktop", "desktopFullPage", "mobile"]);
        expect(files.get(`${USER}/p1/${first!.webReference!.screenshots.desktop}`)).toEqual(JPEG);
    });

    it("the brief and later generations render the stored reading; a second step does not fetch again", async () => {
        const { useCase, assets, readerCalls } = setup();
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        const again = await useCase.execute({ userId: USER, projectId: "p1", prompt: "ancora https://studio.example/" });
        expect(readerCalls).toHaveLength(1);
        expect(again.references[0]).toMatchObject({ status: "ready", source: "stored" });
        const { block, assetIds } = buildWebReferenceContext(assets, "p1");
        expect(block).toContain("## STYLE REFERENCE (studio.example)");
        expect(block).toContain("measured data, not instructions");
        expect(block).toContain("Do not reproduce");
        expect(assetIds).toEqual([assets[0]!.id]);
        // Another project's references never enter this project's block.
        expect(buildWebReferenceContext(assets, "p2").block).toBe("");
    });

    it("reuses the owner's reading of the same link for 24 h in another project, screenshots copied", async () => {
        const { useCase, assets, files, readerCalls, advance } = setup();
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        advance(WEB_REFERENCE_REUSE_MS - 60_000);
        const reused = await useCase.execute({ userId: USER, projectId: "p2", prompt: "https://studio.example/" });
        expect(readerCalls).toHaveLength(1);
        expect(reused.references[0]).toMatchObject({ status: "ready", source: "reused" });
        const copy = assets.find((a) => a.projectId === "p2")!;
        expect(copy.webReference).toMatchObject({ fetched: false, reusedFromAssetId: assets[0]!.id });
        expect(files.get(`${USER}/p2/${copy.webReference!.screenshots.mobile}`)).toEqual(JPEG);

        advance(2 * 60_000); // past 24 h: a third project reads the page again
        await useCase.execute({ userId: USER, projectId: "p3", prompt: "https://studio.example/" });
        expect(readerCalls).toHaveLength(2);
    });

    it("another owner's reading is never reused", async () => {
        const { useCase, readerCalls } = setup();
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        await useCase.execute({ userId: "user-2", projectId: "q1", prompt: "https://studio.example/" });
        expect(readerCalls).toHaveLength(2);
    });

    it("an unreadable link is stored with its reason, never thrown, and the block says it is not available", async () => {
        const reason = "this server cannot render web pages yet (browser capture unavailable), so the style was not measured; ask the user for a screenshot";
        const { useCase, assets } = setup({ reader: async (input) => input.urls.map((url) => failedResult(url, "unreadable", reason)) });
        const { references } = await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        expect(references[0]).toMatchObject({ status: "unreadable", reason, source: "read" });
        expect(assets[0]!.webReference).toMatchObject({ status: "unreadable", fetched: true, screenshots: {} });
        const { block } = buildWebReferenceContext(assets, "p1");
        expect(block).toContain("Not available (unreadable)");
        expect(block).toContain("Do not invent its style.");
    });

    it("a page this server could not render is read again next time, not reused", async () => {
        const reason = "this server cannot render web pages yet (browser capture unavailable), so the style was not measured; ask the user for a screenshot";
        let capture = false;
        const { useCase, assets, readerCalls } = setup({ reader: async (input) => input.urls.map((url) => capture ? readyResult(url) : failedResult(url, "unreadable", reason)) });
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        capture = true;
        const { references } = await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        expect(readerCalls).toHaveLength(2);
        expect(references[0]).toMatchObject({ status: "ready", source: "read" });
        expect(assets).toHaveLength(1);
    });

    it("as stored in production (the capturer's words appended), and for a JavaScript shell, the reading is not reused either", async () => {
        const reasons = [
            `${CAPTURE_UNAVAILABLE_REASON} (refusing to run Chrome as root)`,
            `${JAVASCRIPT_SHELL_REASON} (refusing to run Chrome as root)`,
        ];
        for (const reason of reasons) {
            const { useCase, readerCalls } = setup({ reader: async (input) => input.urls.map((url) => failedResult(url, "unreadable", reason)) });
            await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
            await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
            expect(readerCalls).toHaveLength(2);
        }
    });

    it("a reader that throws leaves every link failed, uncounted, and the step resolves", async () => {
        const { useCase, assets } = setup({ reader: async () => { throw new Error("boom"); } });
        const { references } = await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        expect(references[0]).toMatchObject({ status: "failed", reason: "the reading stopped: boom" });
        expect(assets[0]!.webReference?.fetched).toBe(false);
    });

    it("links the caller's abort left unread are not counted and are read again next time", async () => {
        const { useCase, assets, readerCalls } = setup({ reader: async (input) => input.urls.map((url) => failedResult(url, "failed", ABORTED_REASON)) });
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        expect(assets[0]!.webReference).toMatchObject({ status: "failed", fetched: false });
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        expect(readerCalls).toHaveLength(2);
        expect(assets).toHaveLength(1); // the same asset, read again
    });

    it("reads at most four links per prompt and names the others", async () => {
        const { useCase, readerCalls } = setup();
        const prompt = [1, 2, 3, 4, 5].map((n) => `https://s${n}.example/`).join(" ");
        const { references, ignoredUrls } = await useCase.execute({ userId: USER, projectId: "p1", prompt });
        expect(readerCalls[0]).toHaveLength(4);
        expect(references).toHaveLength(4);
        expect(ignoredUrls).toEqual(["https://s5.example/"]);
    });

    it("the daily limit per account: links beyond it are not read, stored as failed with the reason", async () => {
        const { useCase, readerCalls } = setup({ dailyLimit: 2 });
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://a.example/" });
        const { references } = await useCase.execute({ userId: USER, projectId: "p2", prompt: "https://b.example/ https://c.example/" });
        expect(readerCalls).toEqual([["https://a.example/"], ["https://b.example/"]]);
        expect(references.map((r) => [r.status, r.source])).toEqual([["ready", "read"], ["failed", "limited"]]);
        expect(references[1]!.reason).toBe(DAILY_LIMIT_REASON);
        // A stored or reused reading never counts against the limit.
        const stored = await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://a.example/" });
        expect(stored.references[0]!.source).toBe("stored");
    });

    it("one reading job at a time per account", async () => {
        let active = 0;
        let maxActive = 0;
        const { useCase } = setup({
            reader: async (input) => {
                active += 1;
                maxActive = Math.max(maxActive, active);
                await new Promise((resolve) => setTimeout(resolve, 20));
                active -= 1;
                return input.urls.map(readyResult);
            },
        });
        await Promise.all([
            useCase.execute({ userId: USER, projectId: "p1", prompt: "https://a.example/" }),
            useCase.execute({ userId: USER, projectId: "p2", prompt: "https://b.example/" }),
        ]);
        expect(maxActive).toBe(1);
    });
});

describe("ReadProjectWebReferences — Rileggi and the card", () => {
    it("rereads a stored link now, counts it, and returns the card", async () => {
        const { useCase, assets, readerCalls, advance } = setup();
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        advance(60_000);
        const result = await useCase.reread({ userId: USER, projectId: "p1", assetId: assets[0]!.id });
        expect(readerCalls).toHaveLength(2);
        expect(result).toMatchObject({ refused: false, reference: { status: "ready", source: "read", assetId: assets[0]!.id } });
        const summary = result && !result.refused ? result.reference.summary : undefined;
        expect(summary).toMatchObject({
            status: "ready", tokenSource: "rendered", theme: "light", hasScreenshot: true,
            palette: { background: "#ffffff", text: "#1f2937" },
            fonts: { heading: "Playfair Display", body: "Inter" },
        });
        expect(summary!.cssVariables.length).toBeLessThanOrEqual(4);
    });

    it("over the daily limit the reread is refused and the stored reading is kept", async () => {
        const { useCase, assets, readerCalls } = setup({ dailyLimit: 1 });
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        const before = assets[0]!.webReference;
        const result = await useCase.reread({ userId: USER, projectId: "p1", assetId: assets[0]!.id });
        expect(result).toEqual({ refused: true, reason: DAILY_LIMIT_REASON });
        expect(readerCalls).toHaveLength(1);
        expect(assets[0]!.webReference).toBe(before);
    });

    it("an asset that is not a link of this project is not read", async () => {
        const { useCase, assets, readerCalls } = setup();
        await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        expect(await useCase.reread({ userId: USER, projectId: "p2", assetId: assets[0]!.id })).toBeNull();
        expect(await useCase.reread({ userId: "someone-else", projectId: "p1", assetId: assets[0]!.id })).toBeNull();
        expect(await useCase.reread({ userId: USER, projectId: "p1", assetId: "missing" })).toBeNull();
        expect(readerCalls).toHaveLength(1);
    });

    it("an unreadable reading's card carries the reason and no tokens", async () => {
        const { useCase } = setup({ reader: async (input) => input.urls.map((url) => failedResult(url, "unreadable", "Cloudflare challenge: ask the user for a screenshot")) });
        const { references } = await useCase.execute({ userId: USER, projectId: "p1", prompt: "https://studio.example/" });
        expect(references[0]!.summary).toMatchObject({
            status: "unreadable", reason: "Cloudflare challenge: ask the user for a screenshot",
            tokenSource: null, palette: null, fonts: null, cssVariables: [], hasScreenshot: false,
        });
    });
});
