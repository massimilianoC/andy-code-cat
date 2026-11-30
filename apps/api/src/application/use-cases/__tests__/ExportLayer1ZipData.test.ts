/**
 * Export with the project's data: the ZIP carries data/ only after the declaration is recorded,
 * and refuses rather than silently dropping the data when it cannot include it.
 */
import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import AdmZip from "adm-zip";
import type { PreviewSnapshot } from "../../../domain/entities/PreviewSnapshot";
import type { ProjectDataCapability } from "../../../domain/projectData/ProjectDataCapability";
import { ProjectDataRegistry } from "../../projectData/ProjectDataRegistry";

vi.mock("../../../infra/capture/PuppeteerCaptureService", async (original) => ({
    ...(await original<typeof import("../../../infra/capture/PuppeteerCaptureService")>()),
    captureHtml: vi.fn(async () => null),
}));

const snapshot: PreviewSnapshot = {
    id: "snapshot-1",
    projectId: "project-1",
    conversationId: "conversation-1",
    isActive: true,
    artifacts: { html: "<!doctype html><html><head></head><body><main>Site</main></body></html>", css: "main{}", js: "" },
    createdAt: new Date("2026-11-30T00:00:00.000Z"),
};

let dir: string;

beforeAll(() => {
    process.env.MONGODB_URI = "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET = "test-access-secret";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
    process.env.EXPORT_JWT_SECRET = "test-export-secret";
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "export-data-"));
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function forms(): ProjectDataCapability {
    return {
        id: "forms",
        label: "Form submissions",
        policy: { atLimit: "refuse" },
        groups: vi.fn(async () => [{ id: "contact", label: "contact", records: 1 }]),
        list: vi.fn(async () => ({ items: [], total: 0 })),
        exportRecords: vi.fn(async () => [{ id: "s1", groupId: "contact", createdAt: new Date("2026-11-29T10:00:00.000Z"), data: { fields: { name: "Ada" } } }]),
        deleteRecord: vi.fn(async () => false),
        clear: vi.fn(async () => 0),
    };
}

async function setup(options: { recorded?: boolean; wired?: boolean } = {}) {
    const { ExportLayer1Zip } = await import("../ExportLayer1Zip");
    const { LocalFileStorage } = await import("../../../infra/storage/LocalFileStorage");
    const storage = Object.create(LocalFileStorage.prototype) as InstanceType<typeof LocalFileStorage>;
    storage.exportZipPath = (_user: string, _project: string, id: string) => path.join(dir, `${id}.zip`);
    const exportRepo = {
        create: vi.fn(async (input: Record<string, unknown>) => ({ ...input, id: `export-${Math.random().toString(16).slice(2)}`, status: "pending", downloadCount: 0, createdAt: new Date() })),
        updateReady: vi.fn(async () => null),
        updateFailed: vi.fn(),
    };
    const capability = forms();
    const projects = { recordDataExportResponsibility: vi.fn(async () => options.recorded ?? true) };
    const useCase = new ExportLayer1Zip(
        exportRepo as any,
        { findById: vi.fn(async () => snapshot), getActiveForProject: vi.fn(async () => snapshot) } as any,
        storage,
        undefined,
        options.wired === false ? undefined : { registry: new ProjectDataRegistry([capability]), projects },
    );
    return { useCase, exportRepo, projects, capability };
}

const base = { projectId: "project-1", userId: "user-1", projectName: "Demo" };

describe("ExportLayer1Zip — project data", () => {
    it("leaves data out of a site-only export and never reads it", async () => {
        const { useCase, projects, capability } = await setup();
        const result = await useCase.execute(base);
        const zip = new AdmZip(path.join(dir, `${result.id}.zip`));
        expect(zip.getEntries().map((entry) => entry.entryName).filter((name) => name.startsWith("data/"))).toEqual([]);
        expect(projects.recordDataExportResponsibility).not.toHaveBeenCalled();
        expect(capability.exportRecords).not.toHaveBeenCalled();
    });

    it("records the declaration, then adds an importable dump rebuilt for this export", async () => {
        const { useCase, exportRepo, projects } = await setup();
        const result = await useCase.execute({ ...base, includeData: true, dataResponsibility: { noticeVersion: "2026-11-30" } });

        expect(projects.recordDataExportResponsibility).toHaveBeenCalledWith("project-1", "user-1", expect.objectContaining({ noticeVersion: "2026-11-30", acceptedAt: expect.any(Date) }));
        const zip = new AdmZip(path.join(dir, `${result.id}.zip`));
        const names = zip.getEntries().map((entry) => entry.entryName);
        expect(names).toEqual(expect.arrayContaining(["site/index.html", "README.md", "data/forms.json", "data/manifest.json", "data/README.md"]));
        expect(JSON.parse(zip.readAsText("data/forms.json"))).toEqual({ _id: "s1", groupId: "contact", createdAt: { $date: "2026-11-29T10:00:00.000Z" }, data: { fields: { name: "Ada" } } });
        expect(zip.readAsText("README.md")).toContain("versione 2026-11-30");
        expect(result.filesIncluded).toEqual(expect.arrayContaining(["data/forms.json", "data/manifest.json"]));
        expect(exportRepo.updateReady).toHaveBeenCalledWith(result.id, expect.objectContaining({
            data: expect.objectContaining({ noticeVersion: "2026-11-30", capabilities: [{ capability: "forms", exported: 1, total: 1, truncated: false }] }),
        }));
    });

    it("refuses when the declaration cannot be recorded, before reading any data", async () => {
        const { useCase, capability, exportRepo } = await setup({ recorded: false });
        await expect(useCase.execute({ ...base, includeData: true, dataResponsibility: { noticeVersion: "2026-11-30" } })).rejects.toThrow("Project not found");
        expect(capability.exportRecords).not.toHaveBeenCalled();
        expect(exportRepo.create).not.toHaveBeenCalled();
    });

    it("refuses without the declaration, and when data export is not wired", async () => {
        const { useCase } = await setup();
        await expect(useCase.execute({ ...base, includeData: true })).rejects.toThrow(/declaration/);
        const unwired = await setup({ wired: false });
        await expect(unwired.useCase.execute({ ...base, includeData: true, dataResponsibility: { noticeVersion: "2026-11-30" } })).rejects.toThrow(/not wired/);
    });
});
