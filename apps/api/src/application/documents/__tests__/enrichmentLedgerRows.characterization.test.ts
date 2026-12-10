import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The cost-ledger rows the enrichment pipeline writes for its three provider calls (vision, document
 * brief, dataset appendix), pinned so the move of those calls onto the provider gateway (C0 M7) can
 * be proven to keep them. Rows are read from whichever writer the code under test uses: the cost
 * service's `record` (the pipeline's own hand-written record) or the gateway's test ledger.
 */
vi.mock("../../../config", () => ({
    env: {
        enrichmentEnabled: true,
        enrichmentDocumentParsing: true,
        enrichmentDocumentLlmPass: true,
        enrichmentImageAnalysis: true,
        enrichmentInjectLayerD: true,
        ENRICHMENT_TEXT_PROVIDER: "siliconflow",
        ENRICHMENT_TEXT_MODEL: "vendor/text-model",
        ENRICHMENT_VISION_PROVIDER: "siliconflow",
        ENRICHMENT_VISION_MODEL: "vendor/vision-model",
        providerApiKeys: { openrouter: "test-key" },
        LLM_DEFAULT_PROVIDER: "siliconflow",
        LLM_MAX_COMPLETION_TOKENS: 32000,
        COST_POLICY_TEXT_EUR_PER_1K_TOKENS: 0.002,
        COST_POLICY_IMAGE_EUR_PER_ASSET: 0.02,
        COST_POLICY_VIDEO_EUR_PER_ASSET: 0.2,
        COST_POLICY_USD_TO_EUR_RATE: 0.92,
        COST_POLICY_PROVIDER_MARKUP_FACTOR: 1.2,
    },
}));

import { CostTransactionService } from "../../cost/CostTransactionService";
import { testLedger } from "../../../testing/providerGatewaySetup";
import { AssetEnrichmentPipeline } from "../enrichment/AssetEnrichmentPipeline";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let handRows: Array<any> = [];

function rows() {
    return [...handRows, ...testLedger.rows].map((priced) => ({
        resourceType: priced.input.resourceType,
        resourceSubtype: priced.input.resourceSubtype,
        units: priced.input.units,
        providerCostUsd: priced.providerCostUsd,
        costBasis: priced.costBasis,
        sourceRef: priced.input.sourceRef,
        meta: {
            taskKey: priced.input.meta?.taskKey,
            provider: priced.input.meta?.provider,
            model: priced.input.meta?.model,
            assetId: priced.input.meta?.assetId,
        },
        totalEur: priced.totalEur,
    }));
}

const catalogOf = (provider: "siliconflow" | "openrouter") => ({
    execute: vi.fn(async () => ({
        source: "env",
        providers: [{
            provider, baseUrl: "https://llm.test/v1", apiType: "openai-compatible",
            authType: provider === "openrouter" ? "bearer" : "none", isActive: true, models: [],
            createdAt: new Date(), updatedAt: new Date(),
        }],
    })),
});

const SOURCE = { conversationId: "conv-1", messageId: "msg-1", backgroundTaskId: "task-1" };
const REPLY = JSON.stringify({ documentType: "report", purposeSentence: "A report", analyticalSummary: "Sales grow", dominantHex: ["#ff0000"], sceneDescription: "a mug" });

const reply = (usage: Record<string, unknown> | undefined, content = REPLY) => new Response(JSON.stringify({
    id: "gen-1",
    choices: [{ message: { content }, finish_reason: "stop" }], usage,
}), { status: 200, headers: { "Content-Type": "application/json" } });

const TEXT_ASSET = {
    id: "asset-doc", userId: "user-1", projectId: "project-1", mimeType: "text/plain", originalFilename: "a.txt",
    enrichmentTrace: undefined,
};
const CSV_ASSET = { ...TEXT_ASSET, id: "asset-csv", mimeType: "text/csv", originalFilename: "a.csv" };
const IMAGE_ASSET = { ...TEXT_ASSET, id: "asset-img", mimeType: "image/png", originalFilename: "a.png" };

const DOC_TEXT = Buffer.from("Quarterly report. ".repeat(20));
const CSV_TEXT = Buffer.from(["region,sales,units", ...Array.from({ length: 260 }, (_, i) => `r${i % 7},${100 + i},${i % 13}`)].join("\n"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function enrich(asset: Record<string, unknown>, fileBuffer: Buffer, provider: "siliconflow" | "openrouter", responder: () => Response | Promise<Response>) {
    vi.stubGlobal("fetch", vi.fn(async () => responder()));
    const traces: unknown[] = [];
    const assetRepository = {
        saveEnrichmentTrace: vi.fn(async (_id: string, _projectId: string, trace: unknown) => { traces.push(trace); return null; }),
        update: vi.fn(async () => null),
    };
    return new AssetEnrichmentPipeline().enrich({
        asset: asset as never,
        fileBuffer,
        getLlmCatalog: catalogOf(provider) as never,
        assetRepository: assetRepository as never,
        sourceContext: SOURCE,
    }).then((trace) => ({ trace, traces }));
}

describe("enrichment ledger rows (characterization)", () => {
    beforeEach(() => {
        handRows = [];
        const original = CostTransactionService.instance.record.bind(CostTransactionService.instance);
        vi.spyOn(CostTransactionService.instance, "record").mockImplementation((input) => {
            const priced = original(input);
            handRows.push(priced);
            return priced;
        });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("vision, SiliconFlow: the usage and the price table", async () => {
        const { trace } = await enrich(IMAGE_ASSET, PNG, "siliconflow", () => reply({ prompt_tokens: 500, completion_tokens: 120, total_tokens: 620 }));
        expect(rows()).toMatchSnapshot();
        expect(trace.provenance.llmCostEur).toBe(rows()[0]!.totalEur);
        expect(trace.provenance.llmTokensUsed).toBe(620);
    });

    it("vision, OpenRouter: the provider's own cost", async () => {
        await enrich(IMAGE_ASSET, PNG, "openrouter", () => reply({ prompt_tokens: 500, completion_tokens: 120, total_tokens: 620, cost: 0.0031 }));
        expect(rows()).toMatchSnapshot();
    });

    it("vision, no usage reported: a zero-token row (price table)", async () => {
        const { trace } = await enrich(IMAGE_ASSET, PNG, "siliconflow", () => reply(undefined));
        expect(rows()).toMatchSnapshot();
        expect(trace.provenance.llmCostEur).toBe(0);
    });

    it("document brief, SiliconFlow: the usage and the price table", async () => {
        const { trace } = await enrich(TEXT_ASSET, DOC_TEXT, "siliconflow", () => reply({ prompt_tokens: 800, completion_tokens: 150, total_tokens: 950 }));
        expect(rows()).toMatchSnapshot();
        expect(trace.provenance.llmCostEur).toBe(rows()[0]!.totalEur);
    });

    it("document brief, OpenRouter: the provider's own cost", async () => {
        await enrich(TEXT_ASSET, DOC_TEXT, "openrouter", () => reply({ prompt_tokens: 800, completion_tokens: 150, total_tokens: 950, cost: 0.0052 }));
        expect(rows()).toMatchSnapshot();
    });

    it("document brief, no usage reported: a zero-token row (price table)", async () => {
        const { trace } = await enrich(TEXT_ASSET, DOC_TEXT, "siliconflow", () => reply(undefined));
        expect(rows()).toMatchSnapshot();
        expect(trace.provenance.llmCostEur).toBe(0);
    });

    it("dataset: the brief and the appendix each write a row", async () => {
        const { trace } = await enrich(CSV_ASSET, CSV_TEXT, "siliconflow", () => reply({ prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 }));
        expect(rows()).toMatchSnapshot();
        expect(trace.provenance.llmCostEur).toBeCloseTo(rows().reduce((sum, row) => sum + row.totalEur, 0), 10);
    });
});

describe("enrichment ledger rows on failure (gateway)", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const attempts = () => testLedger.rows.map((row) => ({
        outcome: row.input.outcome,
        basis: row.costBasis,
        taskKey: row.input.meta?.taskKey,
        totalEur: row.totalEur,
        totalTokens: row.input.units?.totalTokens,
        status: row.input.meta?.httpStatus,
        errorKind: row.input.meta?.errorKind,
    }));
    const unparseable = () => reply({ prompt_tokens: 800, completion_tokens: 150, total_tokens: 950 }, "this is not json at all {{{");

    it("vision, a 2xx whose JSON fails to parse: the paid attempt has its row and the trace fails as before", async () => {
        const { trace } = await enrich(IMAGE_ASSET, PNG, "siliconflow", unparseable);
        expect(trace.provenance.enrichmentStatus).toBe("failed");
        expect(trace.provenance.errorMessage).toMatch(/could not be parsed as JSON/);
        const [row] = attempts();
        expect(attempts()).toHaveLength(1);
        expect(row).toMatchObject({ outcome: "succeeded", taskKey: "enrich_image", totalTokens: 950 });
        expect(row!.basis).not.toBe("none");
        expect(row!.totalEur).toBeGreaterThan(0);
    });

    it("document brief, a 2xx whose JSON fails to parse: the paid attempt has its row, the brief fails softly", async () => {
        const { trace } = await enrich(TEXT_ASSET, DOC_TEXT, "siliconflow", unparseable);
        expect(trace.provenance.errorMessage).toMatch(/could not be parsed/);
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "succeeded", taskKey: "enrich_document", totalTokens: 950 })]);
        expect(attempts()[0]!.totalEur).toBeGreaterThan(0);
    });

    it("dataset appendix, a 2xx whose JSON fails to parse: both attempts have a row", async () => {
        await enrich(CSV_ASSET, CSV_TEXT, "siliconflow", unparseable);
        expect(attempts().map((row) => row.taskKey).sort()).toEqual(["enrich_dataset_appendix", "enrich_document"]);
        expect(attempts().every((row) => row.outcome === "succeeded" && row.totalEur > 0)).toBe(true);
    });

    it.each([
        ["vision", IMAGE_ASSET, PNG, "enrich_image"],
        ["document brief", TEXT_ASSET, DOC_TEXT, "enrich_document"],
    ] as const)("%s, non-2xx: one failed/none row at EUR 0", async (_name, asset, buffer, taskKey) => {
        await enrich(asset, buffer, "siliconflow", () => new Response("upstream down", { status: 503 }));
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", taskKey, totalEur: 0, status: 503, errorKind: "http" })]);
    });

    it("dataset appendix, non-2xx: the brief and the appendix each leave a failed/none row", async () => {
        await enrich(CSV_ASSET, CSV_TEXT, "siliconflow", () => new Response("{}", { status: 502 }));
        expect(attempts()).toHaveLength(2);
        expect(attempts().every((row) => row.outcome === "failed" && row.basis === "none" && row.totalEur === 0)).toBe(true);
    });

    it("network error: one failed/none row, the enrichment fails as before", async () => {
        const { trace } = await enrich(TEXT_ASSET, DOC_TEXT, "siliconflow", () => { throw new TypeError("fetch failed"); });
        expect(trace.provenance.errorMessage).toBe("fetch failed");
        expect(attempts()).toEqual([expect.objectContaining({ outcome: "failed", basis: "none", totalEur: 0, errorKind: "network" })]);
    });
});
