import { describe, expect, it } from "vitest";
import { SetProjectCover } from "../SetProjectCover";

const project = { id: "p", ownerUserId: "u", name: "P", createdAt: new Date() };

function useCase(asset: { mimeType: string } | null) {
    const calls: Array<string | null> = [];
    const setCover = new SetProjectCover({
        projects: { setCover: async (_p, _u, assetId) => { calls.push(assetId); return { ...project, ...(assetId ? { coverAssetId: assetId } : {}) }; } },
        assets: { findById: async () => asset as never },
    });
    return { calls, setCover };
}

describe("SetProjectCover", () => {
    it("sets an image of the project as cover", async () => {
        const { calls, setCover } = useCase({ mimeType: "image/png" });
        expect((await setCover.execute("p", "u", "a-1")).coverAssetId).toBe("a-1");
        expect(calls).toEqual(["a-1"]);
    });

    it("refuses an asset that is missing or not an image, without writing", async () => {
        const missing = useCase(null);
        await expect(missing.setCover.execute("p", "u", "a-1")).rejects.toMatchObject({ statusCode: 404, code: "PROJECT_COVER_ASSET_NOT_FOUND" });
        const pdf = useCase({ mimeType: "application/pdf" });
        await expect(pdf.setCover.execute("p", "u", "a-1")).rejects.toMatchObject({ statusCode: 400, code: "PROJECT_COVER_NOT_IMAGE" });
        expect([...missing.calls, ...pdf.calls]).toEqual([]);
    });

    it("goes back to the automatic image with null", async () => {
        const { calls, setCover } = useCase(null);
        expect((await setCover.execute("p", "u", null)).coverAssetId).toBeUndefined();
        expect(calls).toEqual([null]);
    });
});
