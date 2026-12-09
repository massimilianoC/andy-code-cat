import { describe, expect, it } from "vitest";
import type { PreviewSnapshot } from "../../../domain/entities/PreviewSnapshot";
import { CreatePreviewSnapshot } from "../CreatePreviewSnapshot";

function memoryRepository() {
    const snapshots: PreviewSnapshot[] = [];
    return {
        snapshots,
        async create(input: Omit<PreviewSnapshot, "id" | "isActive" | "createdAt"> & { activate: boolean }): Promise<PreviewSnapshot> {
            const { activate, ...rest } = input;
            const snapshot = { ...rest, id: `s-${snapshots.length + 1}`, isActive: activate, createdAt: new Date() } as PreviewSnapshot;
            snapshots.push(snapshot);
            return snapshot;
        },
        async findById(_projectId: string, id: string) { return snapshots.find((s) => s.id === id) ?? null; },
        async getActiveForProject() { return snapshots[snapshots.length - 1] ?? null; },
    };
}

const html = "<!DOCTYPE html><html><head><link rel='stylesheet' href='style.css'></head><body><canvas></canvas><script src='script.js'></script></body></html>";

describe("CreatePreviewSnapshot — artifactProfile (M1)", () => {
    it("stores the profile computed over the stored artifacts and ignores one sent by the client", async () => {
        const repository = memoryRepository();
        const useCase = new CreatePreviewSnapshot(repository as never);
        const forged = { version: "artifact-profile-v1", scannerVersion: 99, score: 100 } as never;

        const { snapshot } = await useCase.execute({
            projectId: "p-1",
            conversationId: "c-1",
            artifacts: { html, css: "canvas{}", js: "let score = 0;" },
            metadata: { model: "m", artifactProfile: forged },
            activate: true,
            profileContext: { presetId: "videogame" },
        });

        const profile = snapshot.metadata?.artifactProfile;
        expect(profile?.scannerVersion).toBe(2);
        expect(profile?.capabilities).toContain("arcade");
        expect(profile?.diagnostics.map((d) => d.code)).toContain("ARCADE_CONFIGURE_MISSING");
        expect(snapshot.metadata?.model).toBe("m");
        expect(snapshot.metadata?.contentHash).toMatch(/^[a-f0-9]{64}$/);
        expect("profileContext" in (repository.snapshots[0] as object)).toBe(false);
    });

    it("makes a new version when only the service manifest changed, and none when nothing did", async () => {
        const repository = memoryRepository();
        const useCase = new CreatePreviewSnapshot(repository as never);
        const page = { html: "<main><div data-andy-form='contact'></div></main>", css: "", js: "" };
        const manifest = {
            version: "service-manifest-v1",
            forms: [{
                id: "contact", kind: "contact", title: "Scrivici", purposeKey: "contact", submitLabel: "Invia", successMessage: "Ricevuto.", privacyNoticeRef: "project-default",
                steps: [{ id: "one", title: "Dati", fields: [{ id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" }] }],
            }],
        } as never;
        const base = await useCase.execute({ projectId: "p-1", conversationId: "c-1", artifacts: page, activate: true });
        const withForm = await useCase.execute({ projectId: "p-1", conversationId: "c-1", parentSnapshotId: base.snapshot.id, artifacts: page, serviceManifest: manifest, activate: true });
        expect(withForm.created).toBe(true);
        expect(withForm.snapshot.serviceManifest).toEqual(manifest);
        const same = await useCase.execute({ projectId: "p-1", conversationId: "c-1", parentSnapshotId: withForm.snapshot.id, artifacts: page, serviceManifest: manifest, activate: true });
        expect(same.created).toBe(false);
        const inherited = await useCase.execute({ projectId: "p-1", conversationId: "c-1", parentSnapshotId: withForm.snapshot.id, artifacts: page, activate: true });
        expect(inherited.created).toBe(false);
    });

    it("records a manifest repair as information", async () => {
        const repository = memoryRepository();
        const useCase = new CreatePreviewSnapshot(repository as never);
        const { snapshot } = await useCase.execute({
            projectId: "p-1",
            conversationId: "c-1",
            artifacts: { html: html.replace("<canvas></canvas>", "<p>x</p>"), css: "p{}", js: "" },
            activate: true,
            profileContext: { manifestRepaired: true },
        });
        expect(snapshot.metadata?.artifactProfile?.diagnostics).toContainEqual({ code: "FORM_MANIFEST_REPAIRED", severity: "I", count: 1 });
    });
});
