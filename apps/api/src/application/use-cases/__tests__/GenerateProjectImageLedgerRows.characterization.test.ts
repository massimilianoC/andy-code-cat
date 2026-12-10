import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The cost-ledger row a successful image generation writes (inline base64 and downloaded-by-URL),
 * pinned so the move of the provider call onto the gateway (C0 M6) can be proven to keep it. Rows
 * are read from whichever writer the code under test uses: the cost service's `record` (hand-written
 * record) or the gateway's test ledger.
 */
vi.mock("../../../config", () => ({
    env: {
        hasSiliconFlowApiKey: true,
        SILICONFLOW_API_KEY: "test-key",
        SILICONFLOW_BASE_URL: "https://api.siliconflow.test/v1",
        SILICONFLOW_IMAGE_MODEL: "black-forest-labs/FLUX.1-schnell",
        SILICONFLOW_IMAGE_SIZE: "1024x1024",
        SILICONFLOW_IMAGE_STEPS: 4,
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.002,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.02,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.2,
    },
}));

import { GenerateProjectImage } from "../GenerateProjectImage";
import { CostTransactionService } from "../../cost/CostTransactionService";
import { testLedger } from "../../../testing/providerGatewaySetup";
import type { ProjectAssetRepository } from "../../../domain/repositories/ProjectAssetRepository";
import type { ProjectAsset } from "../../../domain/entities/ProjectAsset";
import type { IFileStorage } from "../../../infra/storage/IFileStorage";
import type { PromptExecutionLogRepository } from "../../../domain/repositories/PromptExecutionLogRepository";
import type { PromptExecutionLog, PromptExecutionCompletion, NewPendingPromptExecution } from "../../../domain/entities/PromptExecutionLog";

class RecordingJournal implements PromptExecutionLogRepository {
    pending: NewPendingPromptExecution[] = [];
    completions: Array<{ id: string; completion: PromptExecutionCompletion }> = [];

    async createPending(input: NewPendingPromptExecution): Promise<PromptExecutionLog> {
        this.pending.push(input);
        return { ...input, id: `log-${this.pending.length}`, status: "pending", durationMs: 0, createdAt: new Date() } as PromptExecutionLog;
    }
    async complete(id: string, completion: PromptExecutionCompletion): Promise<PromptExecutionLog> {
        this.completions.push({ id, completion });
        return { id } as PromptExecutionLog;
    }
    async create(): Promise<PromptExecutionLog> { throw new Error("not used"); }
    async findActiveByIdempotencyKey(): Promise<PromptExecutionLog | null> { return null; }
    async summarizeByProject() { return { totalCost: 0, totalTokens: 0, runs: 0 }; }
    async summarizeAll() { return { totalCost: 0, totalTokens: 0, runs: 0 }; }
    async summarizeCostsByUser() { return {}; }
    async listRecentByProject(): Promise<PromptExecutionLog[]> { return []; }
    async listRecentAll(): Promise<PromptExecutionLog[]> { return []; }
    async listByWorkSession(): Promise<PromptExecutionLog[]> { return []; }
    async deleteByProject(): Promise<number> { return 0; }
    async stripContentByProject(): Promise<number> { return 0; }
}

/** Minimal in-memory stand-in for ProjectAssetRepository — only what GenerateProjectImage calls. */
class FakeAssetRepository {
    private byId = new Map<string, ProjectAsset>();
    private seq = 0;

    async create(input: Parameters<ProjectAssetRepository["create"]>[0]): Promise<ProjectAsset> {
        const asset: ProjectAsset = {
            id: `asset-${++this.seq}`,
            projectId: input.projectId,
            userId: input.userId,
            scope: input.scope ?? "project",
            originalName: input.originalName,
            storedFilename: input.storedFilename,
            mimeType: input.mimeType,
            fileSize: input.fileSize,
            source: input.source,
            label: input.label,
            useInProject: input.useInProject,
            styleRole: input.styleRole,
            descriptionText: input.descriptionText,
            generationStatus: input.generationStatus,
            generationPrompt: input.generationPrompt,
            generationMetadata: input.generationMetadata,
            semanticMetadata: input.semanticMetadata,
            createdAt: new Date(),
        };
        this.byId.set(asset.id, asset);
        return asset;
    }

    async update(id: string, _projectId: string, _userId: string, data: Partial<ProjectAsset>): Promise<ProjectAsset | null> {
        const existing = this.byId.get(id);
        if (!existing) return null;
        const updated = { ...existing, ...data };
        this.byId.set(id, updated);
        return updated;
    }

    get(id: string): ProjectAsset | undefined {
        return this.byId.get(id);
    }
}

class FakeStorage {
    async saveUpload(): Promise<string> { return "stored"; }
    async deleteUpload(): Promise<void> { }
    uploadFilePath(): string { return "/fake/storage/path"; }
}

function createUseCase(journal?: PromptExecutionLogRepository) {
    const assetRepository = new FakeAssetRepository();
    const storage = new FakeStorage();
    const useCase = new GenerateProjectImage(
        assetRepository as unknown as ProjectAssetRepository,
        storage as unknown as IFileStorage,
        undefined,
        undefined,
        undefined,
        undefined,
        journal,
    );
    return { useCase, assetRepository };
}

/** Polls the fake repository until the background `setTimeout` job has moved the asset out of "queued". */
async function waitForSettledAsset(assetRepository: FakeAssetRepository, assetId: string, timeoutMs = 2000): Promise<ProjectAsset> {
    const start = Date.now();
    for (;;) {
        const asset = assetRepository.get(assetId);
        if (asset && asset.generationStatus !== "queued") return asset;
        if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for asset ${assetId} to settle`);
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}


const GENERATIONS = "https://api.siliconflow.test/v1/images/generations";
const CDN = "https://cdn.siliconflow.test/out/image.png";
const B64 = Buffer.from("fake-image-bytes").toString("base64");

const generationReply = (item: Record<string, unknown>) => new Response(JSON.stringify({
    id: "gen-1", created: 1710000000, data: [item], usage: { prompt_tokens: 12, completion_tokens: 0, total_tokens: 12 },
}), { status: 200 });

let handRows: Array<{ providerCostUsd?: number; costBasis: string; totalEur: number; input: any }> = [];

function rows() {
    return [...handRows, ...testLedger.rows].map((priced) => ({
        resourceType: priced.input.resourceType,
        resourceSubtype: priced.input.resourceSubtype,
        units: priced.input.units,
        providerCostUsd: priced.providerCostUsd,
        costBasis: priced.costBasis,
        sourceRef: priced.input.sourceRef,
        metaKeys: Object.keys(priced.input.meta ?? {}).sort(),
        meta: { provider: priced.input.meta?.provider, model: priced.input.meta?.model, imageSize: priced.input.meta?.imageSize, targetMode: priced.input.meta?.targetMode },
        totalEur: priced.totalEur,
    }));
}

async function generate(journal: RecordingJournal) {
    const { useCase, assetRepository } = createUseCase(journal);
    const result = await useCase.execute({ projectId: "p1", userId: "u1", prompt: "a cabin in the woods", targetMode: "background" });
    const asset = await waitForSettledAsset(assetRepository, result.asset.id);
    return { asset, assetId: result.asset.id };
}

describe("GenerateProjectImage ledger rows (characterization)", () => {
    beforeEach(() => {
        handRows = [];
        const original = CostTransactionService.instance.record.bind(CostTransactionService.instance);
        vi.spyOn(CostTransactionService.instance, "record").mockImplementation((input) => {
            const priced = original(input);
            handRows.push(priced as any);
            return priced;
        });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("inline base64 image: one row, priced from the table, the same figure in the journal and the asset", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => generationReply({ b64_json: B64, width: 1024, height: 1024 })));
        const journal = new RecordingJournal();
        const { asset, assetId } = await generate(journal);
        expect(asset.generationStatus).toBe("ready");
        expect(rows()).toMatchSnapshot();
        const completion = journal.completions[0]!.completion as { costEstimate?: { amount: number } };
        expect(completion.costEstimate?.amount).toBe(rows()[0]!.totalEur);
        expect(asset.generationMetadata?.cost?.amount).toBe(rows()[0]!.totalEur);
        expect(rows()[0]!.sourceRef).toEqual({ assetId, promptExecutionLogId: "log-1" });
    });

    it("image downloaded by URL: the same row", async () => {
        vi.stubGlobal("fetch", vi.fn(async (url: string) => url === CDN
            ? new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } })
            : generationReply({ url: CDN })));
        const { asset } = await generate(new RecordingJournal());
        expect(asset.generationStatus).toBe("ready");
        expect(rows()).toMatchSnapshot();
    });
});

describe("GenerateProjectImage ledger rows on failure (gateway)", () => {
    afterEach(() => vi.unstubAllGlobals());

    const attempts = () => testLedger.rows.map((row) => ({
        outcome: row.input.outcome,
        basis: row.costBasis,
        positive: row.totalEur > 0,
        imageCount: row.input.units?.imageCount,
        status: row.input.meta?.httpStatus,
    }));

    it("the byte download fails after a paid 2xx: the priced row exists and the asset fails as before", async () => {
        vi.stubGlobal("fetch", vi.fn(async (url: string) => url === CDN
            ? new Response("gone", { status: 404 })
            : generationReply({ url: CDN })));
        const { asset } = await generate(new RecordingJournal());
        expect(asset.generationStatus).toBe("failed");
        expect(attempts()).toEqual([{ outcome: "succeeded", basis: "price-table", positive: true, imageCount: 1, status: 200 }]);
    });

    it("the downloaded bytes come back empty: the priced row exists", async () => {
        vi.stubGlobal("fetch", vi.fn(async (url: string) => url === CDN
            ? new Response(new Uint8Array(0), { status: 200, headers: { "content-type": "image/png" } })
            : generationReply({ url: CDN })));
        await generate(new RecordingJournal());
        expect(attempts()).toEqual([{ outcome: "succeeded", basis: "price-table", positive: true, imageCount: 1, status: 200 }]);
    });

    it("non-2xx: one failed/none row at EUR 0 and the asset fails", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
        const journal = new RecordingJournal();
        const { asset } = await generate(journal);
        expect(asset.generationStatus).toBe("failed");
        expect(testLedger.rows.map((row) => [row.input.outcome, row.costBasis, row.totalEur])).toEqual([["failed", "none", 0]]);
        expect(journal.completions[0]!.completion.status).toBe("failed");
    });
});
