import { describe, expect, it, vi } from "vitest";
import { RegenerateMediaByKey } from "../RegenerateMediaByKey";

const baseTrace = {
    id: "trace-1",
    projectId: "project-1",
    userId: "user-1",
    snapshotId: "snapshot-1",
    conversationId: "conversation-1",
    mediaKey: "hero-main",
    request: {
        key: "hero-main",
        kind: "background",
        role: "hero",
        sourceStrategy: "stock",
        semanticQuery: "modern architecture studio",
        alt: "Modern architecture studio",
        width: 1600,
        height: 900,
    },
    resolvedAssetId: "asset-old",
    strategy: "stock",
    providerKind: "stock",
    requestedProvider: "pexels",
    finalProvider: "pexels",
    fallbackUsed: false,
    attemptedProviders: [{ provider: "pexels", status: "success" as const }],
    status: "resolved",
    sourceContext: { route: "chat-preview", selectedElementSelector: "[data-media-key=hero-main]" },
    createdAt: new Date("2026-05-29T00:00:00.000Z"),
};

describe("RegenerateMediaByKey", () => {
    it("regenerates from the latest media trace and persists a new trace", async () => {
        const traceRepository = {
            findLatestByMediaKey: vi.fn(async () => baseTrace),
            createMany: vi.fn(async (input: any[]) => input.map((trace, index) => ({
                id: `trace-new-${index + 1}`,
                createdAt: new Date("2026-05-29T01:00:00.000Z"),
                ...trace,
            }))),
            attachSnapshot: vi.fn(),
        };
        const stockRegenerator = {
            execute: vi.fn(async () => ({
                asset: {
                    id: "asset-new",
                    projectId: "project-1",
                    userId: "user-1",
                    scope: "project" as const,
                    originalName: "stock-image.jpg",
                    storedFilename: "asset-new-stock-image.jpg",
                    mimeType: "image/jpeg",
                    fileSize: 1234,
                    source: "platform_generated" as const,
                    createdAt: new Date("2026-05-29T01:00:00.000Z"),
                },
                assetUrl: "http://localhost:4000/p/media/asset-new",
                provider: "pexels",
                fallbackUsed: false,
                attribution: "Pexels",
                attemptedProviders: [{ provider: "pexels", status: "success" as const }],
            })),
        };

        const useCase = new RegenerateMediaByKey(traceRepository as any, stockRegenerator);
        const result = await useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            mediaKey: "hero-main",
            snapshotId: "snapshot-1",
            offset: 2,
            width: 1200,
            targetMode: "background",
        });

        expect(traceRepository.findLatestByMediaKey).toHaveBeenCalledWith({
            projectId: "project-1",
            userId: "user-1",
            mediaKey: "hero-main",
            snapshotId: "snapshot-1",
        });
        expect(stockRegenerator.execute).toHaveBeenCalledWith(expect.objectContaining({
            query: "modern architecture studio",
            width: 1200,
            height: 900,
            offset: 2,
            suppressNotifications: true,
            allowFallback: false,
        }));
        expect(traceRepository.createMany).toHaveBeenCalledWith([expect.objectContaining({
            mediaKey: "hero-main",
            resolvedAssetId: "asset-new",
            fallbackUsed: false,
            status: "resolved",
            parentSnapshotId: "snapshot-1",
        })]);
        expect(result.traceId).toBe("trace-new-1");
        expect(result.assetUrl).toBe("http://localhost:4000/p/media/asset-new");
    });

    it("propagates provider errors without creating a replacement trace", async () => {
        const traceRepository = {
            findLatestByMediaKey: vi.fn(async () => baseTrace),
            createMany: vi.fn(),
            attachSnapshot: vi.fn(),
        };
        const stockRegenerator = {
            execute: vi.fn(async () => {
                throw new Error("No stock image provider resolved");
            }),
        };
        const useCase = new RegenerateMediaByKey(traceRepository as any, stockRegenerator);

        await expect(useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            mediaKey: "hero-main",
        })).rejects.toThrow("No stock image provider resolved");

        expect(stockRegenerator.execute).toHaveBeenCalledWith(expect.objectContaining({ allowFallback: false }));
        expect(traceRepository.createMany).not.toHaveBeenCalled();
    });

    it("fills a placeholder with no stored search from the element's description", async () => {
        const traceRepository = {
            findLatestByMediaKey: vi.fn(async () => null),
            createMany: vi.fn(async (rows: unknown[]) => rows.map((row, index) => ({ ...(row as object), id: `t-${index}` }))),
            attachSnapshot: vi.fn(),
        };
        const stockRegenerator = {
            execute: vi.fn(async () => ({
                asset: { id: "asset-new" } as any,
                assetUrl: "/assets/asset-new",
                provider: "pexels",
                fallbackUsed: false,
                attribution: "",
                attemptedProviders: [{ provider: "pexels", status: "success" as const }],
            })),
        };
        const useCase = new RegenerateMediaByKey(traceRepository as any, stockRegenerator);

        const result = await useCase.execute({
            projectId: "project-1",
            userId: "user-1",
            mediaKey: "dolce-baba-cometa",
            targetSelector: "[data-pf-id=\"abc\"]",
            fallbackQuery: "Babà al rum con crema",
        });

        expect(stockRegenerator.execute).toHaveBeenCalledWith(expect.objectContaining({ query: "Babà al rum con crema", targetSelector: "[data-pf-id=\"abc\"]" }));
        expect(result.traceId).toBe("t-0");
        expect(traceRepository.createMany).toHaveBeenCalledWith([expect.objectContaining({ mediaKey: "dolce-baba-cometa", strategy: "stock" })]);
    });

    it("without a description, searches the key's words", async () => {
        const stockRegenerator = { execute: vi.fn(async () => ({ asset: { id: "a" } as any, assetUrl: "/a", provider: "pexels", fallbackUsed: false, attribution: "", attemptedProviders: [] })) };
        const useCase = new RegenerateMediaByKey({ findLatestByMediaKey: vi.fn(async () => null), createMany: vi.fn(async () => []), attachSnapshot: vi.fn() } as any, stockRegenerator);
        await useCase.execute({ projectId: "p", userId: "u", mediaKey: "laboratorio-dolci-stelle" });
        expect(stockRegenerator.execute).toHaveBeenCalledWith(expect.objectContaining({ query: "laboratorio dolci stelle" }));
    });

    it("prefers the English search the model wrote for the key over the element's description", async () => {
        const stockRegenerator = { execute: vi.fn(async () => ({ asset: { id: "a" } as any, assetUrl: "/a", provider: "pexels", fallbackUsed: false, attribution: "", attemptedProviders: [] })) };
        const findRequestedQuery = vi.fn(async () => "rum baba soaked sponge cake on marble");
        const useCase = new RegenerateMediaByKey({ findLatestByMediaKey: vi.fn(async () => null), createMany: vi.fn(async () => []), attachSnapshot: vi.fn() } as any, stockRegenerator, findRequestedQuery);
        await useCase.execute({ projectId: "p", userId: "u", mediaKey: "dolce-baba-cometa", fallbackQuery: "Babà al rum con crema" });
        expect(findRequestedQuery).toHaveBeenCalledWith("p", "dolce-baba-cometa");
        expect(stockRegenerator.execute).toHaveBeenCalledWith(expect.objectContaining({ query: "rum baba soaked sponge cake on marble" }));
    });
});
