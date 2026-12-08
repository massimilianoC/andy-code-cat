/**
 * The "reading the links" step of Vibe (STYLE_FROM_URL.md §8, phase U2): the links of a prompt are
 * read as style references FIRST, and what they gave is stored on the project's `url_reference`
 * assets. The brief and every later generation render the stored result (ResolveWebReferenceContext)
 * and never fetch again.
 *
 * One step, three callers: the background run's `reading_links` step, the interactive
 * POST /vibecore/read-links (awaited, bounded) and the prefill stage, which makes sure the links it
 * briefs from were read (a no-op when the step already ran).
 *
 * Per link, in order:
 *   1. the project's `url_reference` asset for it (created through AddUrlReference when missing);
 *   2. a stored reading that is `ready`, or that went to the network in the last 24 h → kept as is;
 *   3. the owner's reading of the same link in another project in the last 24 h → copied (24 h reuse
 *      per URL and owner, screenshots included);
 *   4. otherwise read now through the web-reference module, within the owner's daily limit.
 *
 * Never throws because of a link: a page that cannot be read is stored with its status and reason
 * (and the person is asked for a screenshot); only the caller's own abort stops the step.
 */
import { extractPromptUrls, normalizeReferenceUrl, WEB_REFERENCE_MAX_URLS, type WebReferenceOutcomeDto } from "@andy-code-cat/contracts";
import type { ProjectAsset, ProjectAssetWebReference } from "../../domain/entities/ProjectAsset";
import type { ProjectAssetRepository } from "../../domain/repositories/ProjectAssetRepository";
import type { WebReferenceResult } from "../../domain/webReference/WebReference";
import type { IFileStorage } from "../../infra/storage/IFileStorage";
import type { AddUrlReference } from "../use-cases/AddUrlReference";
import { ABORTED_REASON, isCaptureUnavailableReason, type ReadWebReference } from "./ReadWebReference";
import { summarizeWebReference } from "./summarizeWebReference";

/** A reading is reused for this long, per URL and owner (STYLE_FROM_URL.md §3 step 6). */
export const WEB_REFERENCE_REUSE_MS = 24 * 60 * 60 * 1000;
/**
 * Links one account may send to the network per rolling 24 h. Normal use is a few links per project
 * and a handful of projects a day; reused and stored readings do not count.
 */
export const WEB_REFERENCE_DAILY_READINGS_PER_USER = 30;
/** Longest link stored as a reference (addUrlReferenceSchema). */
const MAX_URL_CHARS = 2000;

const SCREENSHOT_KINDS = ["desktop", "desktopFullPage", "mobile"] as const;

export const DAILY_LIMIT_REASON =
    `the daily limit of ${WEB_REFERENCE_DAILY_READINGS_PER_USER} link readings for this account was reached; the page was not read (try again tomorrow, or attach a screenshot)`;

export interface ReadProjectWebReferencesInput {
    userId: string;
    projectId: string;
    /** The Vibe prompt: its links are what is read (the server detects them, never the client). */
    prompt: string;
    signal?: AbortSignal;
    /** Bound of an awaited reading (interactive). Links still unread then are `failed`, not stored as read. */
    timeoutMs?: number;
}

export interface ReadProjectWebReferencesResult {
    references: WebReferenceOutcomeDto[];
    /** Links beyond the per-prompt ceiling, not read. */
    ignoredUrls: string[];
}

export interface ReadProjectWebReferencesDeps {
    assets: Pick<ProjectAssetRepository, "listByProject" | "saveWebReference" | "findLatestWebReading" | "countWebReadingsSince">;
    addUrlReference: Pick<AddUrlReference, "execute">;
    storage: Pick<IFileStorage, "saveUpload" | "uploadFilePath" | "createReadStream">;
    reader: Pick<ReadWebReference, "execute">;
    now?: () => number;
    dailyLimit?: number;
}

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    return Buffer.concat(chunks);
}

export class ReadProjectWebReferences {
    private readonly now: () => number;
    private readonly dailyLimit: number;
    /** One reading job at a time per account in this process; the next one waits its turn. */
    private readonly running = new Map<string, Promise<unknown>>();

    constructor(private readonly deps: ReadProjectWebReferencesDeps) {
        this.now = deps.now ?? Date.now;
        this.dailyLimit = deps.dailyLimit ?? WEB_REFERENCE_DAILY_READINGS_PER_USER;
    }

    async execute(input: ReadProjectWebReferencesInput): Promise<ReadProjectWebReferencesResult> {
        const all = extractPromptUrls(input.prompt).filter((url) => url.length <= MAX_URL_CHARS);
        if (all.length === 0) return { references: [], ignoredUrls: [] };
        const previous = this.running.get(input.userId) ?? Promise.resolve();
        const job = previous.catch(() => undefined).then(() => this.readLinks(input, all.slice(0, WEB_REFERENCE_MAX_URLS)));
        this.running.set(input.userId, job);
        try {
            return { references: await job, ignoredUrls: all.slice(WEB_REFERENCE_MAX_URLS) };
        } finally {
            if (this.running.get(input.userId) === job) this.running.delete(input.userId);
        }
    }

    private async readLinks(input: ReadProjectWebReferencesInput, urls: string[]): Promise<WebReferenceOutcomeDto[]> {
        const { userId, projectId } = input;
        const now = this.now();
        const since = new Date(now - WEB_REFERENCE_REUSE_MS);
        const existing = (await this.deps.assets.listByProject(projectId, userId, "url_reference"))
            .filter((asset) => asset.projectId === projectId && asset.externalUrl);

        const outcomes = new Map<string, WebReferenceOutcomeDto>();
        const toRead: Array<{ url: string; asset: ProjectAsset }> = [];
        for (const url of urls) {
            const asset = existing.find((candidate) => normalizeReferenceUrl(candidate.externalUrl!) === url)
                ?? await this.deps.addUrlReference.execute({
                    projectId,
                    userId,
                    rawData: { url, styleRole: "inspiration", descriptionText: "Style reference from the Vibe prompt" },
                });
            const stored = asset.webReference;
            // A page this server could not render says nothing about the site: never reused, so the
            // link is read again once the capture works (it still counts toward the daily limit).
            const reusable = (reading: ProjectAssetWebReference | undefined) => Boolean(reading)
                && !isCaptureUnavailableReason(reading!.reason); // the stored reason carries the capturer's words after it
            if (stored && reusable(stored) && (stored.status === "ready" || (stored.fetched && new Date(stored.readAt).getTime() >= since.getTime()))) {
                outcomes.set(url, this.outcome(url, asset.id, stored, "stored"));
                continue;
            }
            const recent = await this.deps.assets.findLatestWebReading(userId, url, since, asset.id);
            if (recent?.webReference && reusable(recent.webReference)) {
                const copy = await this.copyReading(recent, asset, input);
                outcomes.set(url, this.outcome(url, asset.id, copy, "reused"));
                continue;
            }
            toRead.push({ url, asset });
        }

        if (toRead.length > 0) {
            const used = await this.deps.assets.countWebReadingsSince(userId, since);
            const allowed = Math.max(0, this.dailyLimit - used);
            for (const { url, asset } of toRead.slice(allowed)) {
                const limited = await this.store(asset, input, this.unreadResult(url, "failed", DAILY_LIMIT_REASON), false);
                outcomes.set(url, this.outcome(url, asset.id, limited, "limited"));
            }
            const reading = toRead.slice(0, allowed);
            if (reading.length > 0) {
                for (const [url, webReference] of await this.read(reading, input)) {
                    outcomes.set(url, this.outcome(url, reading.find((item) => item.url === url)!.asset.id, webReference, "read"));
                }
            }
        }
        return urls.map((url) => outcomes.get(url)!).filter(Boolean);
    }

    /** Reads through the module; each result is stored as soon as it is final. */
    private async read(items: Array<{ url: string; asset: ProjectAsset }>, input: ReadProjectWebReferencesInput): Promise<Map<string, ProjectAssetWebReference>> {
        const signals = [input.signal, input.timeoutMs ? AbortSignal.timeout(input.timeoutMs) : undefined].filter((s): s is AbortSignal => Boolean(s));
        const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
        const stored = new Map<string, ProjectAssetWebReference>();
        const writes: Promise<void>[] = [];
        const persist = (result: WebReferenceResult, index: number, readByModule = true) => {
            const item = items[index];
            if (!item) return;
            // A link the abort left unread is not a reading: stored as failed so the brief says so,
            // but neither counted nor reused, and the next step may read it.
            const fetched = readByModule && !(result.status === "failed" && result.reason === ABORTED_REASON);
            writes.push(this.store(item.asset, input, result, fetched).then((webReference) => { stored.set(item.url, webReference); }));
        };
        try {
            await this.deps.reader.execute({ urls: items.map((item) => item.url), signal, onProgress: persist });
        } catch (error) {
            // Not a link's fault (input error, a bug): every link not stored yet is failed, the run goes on.
            const reason = `the reading stopped: ${error instanceof Error ? error.message : String(error)}`;
            console.warn("[web-reference] reading failed", { projectId: input.projectId, reason });
            // onProgress runs once per URL, in order: the ones after the last call were never final.
            for (let index = writes.length; index < items.length; index += 1) {
                persist(this.unreadResult(items[index]!.url, "failed", reason), index, false);
            }
        }
        await Promise.all(writes);
        return stored;
    }

    private unreadResult(url: string, status: WebReferenceResult["status"], reason: string): WebReferenceResult {
        let host: string | null = null;
        try { host = new URL(url).hostname; } catch { /* stays null */ }
        return {
            url, finalUrl: null, host, status, reason, meta: null, tokens: null, outline: [], landmarks: [], tone: null,
            textSample: "", images: [], logoCandidates: [], screenshots: null,
            trace: { startedAt: new Date(this.now()).toISOString(), durationMs: 0, staticFetch: null, capture: null },
        };
    }

    private async store(asset: ProjectAsset, input: ReadProjectWebReferencesInput, result: WebReferenceResult, fetched: boolean): Promise<ProjectAssetWebReference> {
        const { screenshots, ...rest } = result;
        const files: ProjectAssetWebReference["screenshots"] = {};
        if (screenshots) {
            for (const kind of SCREENSHOT_KINDS) {
                const filename = `${asset.id}-web-${kind}.jpg`;
                await this.deps.storage.saveUpload(input.userId, input.projectId, filename, screenshots[kind], "image/jpeg")
                    .then(() => { files[kind] = filename; })
                    .catch((error: unknown) => console.warn("[web-reference] screenshot not stored", { assetId: asset.id, kind, error: String(error) }));
            }
        }
        const webReference: ProjectAssetWebReference = {
            status: result.status,
            reason: result.reason,
            readAt: new Date(this.now()),
            fetched,
            result: rest,
            screenshots: files,
        };
        await this.deps.assets.saveWebReference(asset.id, input.projectId, input.userId, webReference);
        return webReference;
    }

    /** The owner's recent reading of the same link, copied onto this project's asset. */
    private async copyReading(source: ProjectAsset, target: ProjectAsset, input: ReadProjectWebReferencesInput): Promise<ProjectAssetWebReference> {
        const original = source.webReference!;
        const files: ProjectAssetWebReference["screenshots"] = {};
        for (const kind of SCREENSHOT_KINDS) {
            const from = original.screenshots[kind];
            if (!from) continue;
            const filename = `${target.id}-web-${kind}.jpg`;
            try {
                const buffer = await readAll(await this.deps.storage.createReadStream(this.deps.storage.uploadFilePath(source.userId, source.projectId, from)));
                await this.deps.storage.saveUpload(input.userId, input.projectId, filename, buffer, "image/jpeg");
                files[kind] = filename;
            } catch (error) {
                console.warn("[web-reference] screenshot not copied", { from: source.id, kind, error: String(error) });
            }
        }
        const webReference: ProjectAssetWebReference = {
            status: original.status,
            reason: original.reason,
            readAt: original.readAt,
            fetched: false,
            reusedFromAssetId: source.id,
            result: original.result,
            screenshots: files,
        };
        await this.deps.assets.saveWebReference(target.id, input.projectId, input.userId, webReference);
        return webReference;
    }

    private outcome(url: string, assetId: string, webReference: ProjectAssetWebReference, source: WebReferenceOutcomeDto["source"]): WebReferenceOutcomeDto {
        return {
            url,
            host: webReference.result.host,
            status: webReference.status,
            reason: webReference.reason,
            assetId,
            source,
            summary: summarizeWebReference(webReference),
        };
    }

    /**
     * "Rileggi": a new reading of one url_reference asset of the project, now, whatever is stored. It
     * counts toward the daily limit and is refused over it (the stored reading is then kept). Null when
     * the asset is not a readable link of this project.
     */
    async reread(input: { userId: string; projectId: string; assetId: string; signal?: AbortSignal; timeoutMs?: number }): Promise<
        { refused: false; reference: WebReferenceOutcomeDto } | { refused: true; reason: string } | null
    > {
        const asset = (await this.deps.assets.listByProject(input.projectId, input.userId, "url_reference"))
            .find((candidate) => candidate.id === input.assetId && candidate.projectId === input.projectId);
        const url = asset?.externalUrl ? normalizeReferenceUrl(asset.externalUrl) : null;
        if (!asset || !url || url.length > MAX_URL_CHARS) return null;
        const previous = this.running.get(input.userId) ?? Promise.resolve();
        const job = previous.catch(() => undefined).then(async () => {
            const used = await this.deps.assets.countWebReadingsSince(input.userId, new Date(this.now() - WEB_REFERENCE_REUSE_MS));
            if (used >= this.dailyLimit) return { refused: true as const, reason: DAILY_LIMIT_REASON };
            const stored = await this.read([{ url, asset }], { ...input, prompt: url });
            const reading = stored.get(url);
            if (!reading) return { refused: true as const, reason: "the reading did not complete" };
            return { refused: false as const, reference: this.outcome(url, asset.id, reading, "read") };
        });
        this.running.set(input.userId, job);
        try {
            return await job;
        } finally {
            if (this.running.get(input.userId) === job) this.running.delete(input.userId);
        }
    }
}
