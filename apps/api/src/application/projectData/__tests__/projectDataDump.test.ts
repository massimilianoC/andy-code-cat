import { describe, it, expect, vi } from "vitest";
import { PROJECT_DATA_EXPORT_MAX_RECORDS } from "@andy-code-cat/contracts";
import { ProjectDataRegistry } from "../ProjectDataRegistry";
import { buildProjectDataDump } from "../projectDataDump";
import type { ProjectDataCapability, ProjectDataRecord } from "../../../domain/projectData/ProjectDataCapability";

const scope = { ownerUserId: "u1", projectId: "p1" };
const exportedAt = new Date("2026-11-30T12:00:00.000Z");

function record(id: string, groupId: string, data: Record<string, unknown>): ProjectDataRecord {
    return { id, groupId, createdAt: new Date("2026-11-29T10:00:00.000Z"), data };
}

function capability(id: string, records: ProjectDataRecord[], total = records.length): ProjectDataCapability {
    return {
        id,
        label: id.toUpperCase(),
        policy: { atLimit: "refuse" },
        groups: vi.fn(async () => [{ id: "main", label: "main", records: total }]),
        list: vi.fn(async () => ({ items: [], total: 0 })),
        exportRecords: vi.fn(async () => records),
        deleteRecord: vi.fn(async () => false),
        clear: vi.fn(async () => 0),
    };
}

describe("buildProjectDataDump", () => {
    it("writes one MongoDB Extended JSON document per line for every capability, with the full scope", async () => {
        const forms = capability("forms", [record("f1", "contact", { fields: { email: "a@example.test" } })]);
        const leaderboard = capability("leaderboard", [record("l1", "main", { player: "ABC", score: 9 }), record("l2", "main", { player: "XYZ", score: 3 })]);
        const dump = await buildProjectDataDump(new ProjectDataRegistry([forms, leaderboard]), scope, { exportedAt, noticeVersion: "v1" });

        expect(forms.exportRecords).toHaveBeenCalledWith(scope, undefined, PROJECT_DATA_EXPORT_MAX_RECORDS);
        expect(Object.keys(dump.files).sort()).toEqual(["data/README.md", "data/forms.json", "data/leaderboard.json", "data/manifest.json"]);

        const lines = dump.files["data/leaderboard.json"]!.trimEnd().split("\n").map((line) => JSON.parse(line));
        expect(lines).toEqual([
            { _id: "l1", groupId: "main", createdAt: { $date: "2026-11-29T10:00:00.000Z" }, data: { player: "ABC", score: 9 } },
            { _id: "l2", groupId: "main", createdAt: { $date: "2026-11-29T10:00:00.000Z" }, data: { player: "XYZ", score: 3 } },
        ]);
        expect(JSON.parse(dump.files["data/forms.json"]!)).toMatchObject({ _id: "f1", data: { fields: { email: "a@example.test" } } });
    });

    it("states the declaration, the counts and the import commands", async () => {
        const dump = await buildProjectDataDump(new ProjectDataRegistry([capability("forms", [record("f1", "contact", {})])]), scope, { exportedAt, noticeVersion: "v1" });
        const manifest = JSON.parse(dump.files["data/manifest.json"]!);
        expect(manifest).toMatchObject({
            exportedAt: exportedAt.toISOString(),
            dataResponsibilityNoticeVersion: "v1",
            capabilities: [{ capability: "forms", file: "data/forms.json", collection: "forms", exported: 1, total: 1, truncated: false }],
        });
        const readme = dump.files["data/README.md"]!;
        expect(readme).toContain('mongoimport --uri "$MONGODB_URI" --collection forms --file data/forms.json');
        expect(readme).toContain("versione v1");
    });

    it("says so when a capability holds more records than one export carries", async () => {
        const dump = await buildProjectDataDump(new ProjectDataRegistry([capability("forms", [record("f1", "contact", {})], 25_000)]), scope, { exportedAt, noticeVersion: "v1" });
        expect(dump.entries[0]).toMatchObject({ exported: 1, total: 25_000, truncated: true });
        expect(dump.files["data/README.md"]).toContain("solo i 10000 record più recenti");
    });

    it("writes an empty file for a capability without records", async () => {
        const dump = await buildProjectDataDump(new ProjectDataRegistry([capability("forms", [], 0)]), scope, { exportedAt, noticeVersion: "v1" });
        expect(dump.files["data/forms.json"]).toBe("");
        expect(dump.entries[0]).toMatchObject({ exported: 0, total: 0, truncated: false });
    });
});
