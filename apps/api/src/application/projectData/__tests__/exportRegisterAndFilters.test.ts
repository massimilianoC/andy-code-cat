import { describe, expect, it } from "vitest";
import { ManageProjectData } from "../ManageProjectData";
import { ProjectDataRegistry } from "../ProjectDataRegistry";
import { ProjectDataExportRegister, decodeExportCursor, sha256Hex } from "../exportRegister";
import { FormSubjectRequests } from "../../forms/FormSubjectRequests";
import type { ProjectDataCapability, ProjectDataFilter, ProjectDataListQuery, ProjectDataRecord } from "../../../domain/projectData/ProjectDataCapability";
import type { NewProjectDataExportEntry } from "../../../domain/projectData/ProjectDataExportLog";

const scope = { ownerUserId: "owner-1", projectId: "project-1" };
const at = new Date("2026-12-01T09:00:00.000Z");
const records: ProjectDataRecord[] = [
    { id: "r1", groupId: "main", createdAt: new Date("2026-11-30T10:00:00.000Z"), data: { player: "ADA", score: 9 } },
    { id: "r2", groupId: "main", createdAt: new Date("2026-12-01T08:00:00.000Z"), data: { player: "BOB", score: 7 } },
];

function inView(record: ProjectDataRecord, filter: ProjectDataFilter): boolean {
    if (filter.groupId && record.groupId !== filter.groupId) return false;
    if (filter.search && !JSON.stringify(record.data).toLowerCase().includes(filter.search.toLowerCase())) return false;
    if (filter.from && record.createdAt < filter.from) return false;
    if (filter.to && record.createdAt > filter.to) return false;
    return true;
}

function capability(seen: { list: ProjectDataListQuery[]; exports: ProjectDataFilter[] }): ProjectDataCapability {
    return {
        id: "leaderboard",
        label: "Leaderboards",
        policy: { atLimit: "keep_best" },
        groups: async () => [{ id: "main", label: "main", records: records.length }],
        list: async (_scope, query) => {
            seen.list.push(query);
            const items = records.filter((record) => inView(record, query));
            return { items, total: items.length };
        },
        exportRecords: async (_scope, filter) => {
            seen.exports.push(filter);
            return records.filter((record) => inView(record, filter));
        },
        deleteRecord: async () => false,
        clear: async () => 0,
    };
}

describe("filters of the owner's view", () => {
    it("passes search and date range to the list, as dates", async () => {
        const seen = { list: [] as ProjectDataListQuery[], exports: [] as ProjectDataFilter[] };
        const manage = new ManageProjectData(new ProjectDataRegistry([capability(seen)]));
        const page = await manage.list(scope, "leaderboard", { page: 1, limit: 50, search: "ada", from: "2026-11-30T00:00:00+01:00", to: "2026-11-30T23:59:59.999+01:00" });
        expect(page.total).toBe(1);
        expect(seen.list[0]).toMatchObject({ search: "ada", from: new Date("2026-11-29T23:00:00.000Z"), to: new Date("2026-11-30T22:59:59.999Z") });
    });

    it("exports the current view, counts its total and records it in the register — never the content", async () => {
        const seen = { list: [] as ProjectDataListQuery[], exports: [] as ProjectDataFilter[] };
        const recorded: NewProjectDataExportEntry[] = [];
        const manage = new ManageProjectData(new ProjectDataRegistry([capability(seen)]), { record: async (entry) => { recorded.push(entry); return { id: "x", ...entry }; } });
        const file = await manage.exportFile(scope, "leaderboard", { format: "csv", groupId: "main", from: "2026-12-01T00:00:00Z" }, at);
        expect(file.exported).toBe(1);
        expect(file.total).toBe(1);
        expect(seen.exports[0]).toMatchObject({ groupId: "main", from: new Date("2026-12-01T00:00:00Z") });
        expect(recorded).toHaveLength(1);
        expect(recorded[0]).toMatchObject({
            ownerUserId: "owner-1", projectId: "project-1", userId: "owner-1", capability: "leaderboard", groupId: "main",
            filter: { from: new Date("2026-12-01T00:00:00Z") }, format: "csv", rows: 1, sha256: sha256Hex(file.body), at,
        });
        expect(JSON.stringify(recorded[0])).not.toContain("BOB");
    });

    it("fails the export when the register cannot be written", async () => {
        const seen = { list: [] as ProjectDataListQuery[], exports: [] as ProjectDataFilter[] };
        const manage = new ManageProjectData(new ProjectDataRegistry([capability(seen)]), { record: async () => { throw new Error("db down"); } });
        await expect(manage.exportFile(scope, "leaderboard", { format: "json" }, at)).rejects.toThrow("db down");
    });
});

describe("export register pages", () => {
    it("decodes only well-formed cursors", () => {
        expect(decodeExportCursor("2026-12-01T09:00:00.000Z_abc-1")).toEqual({ at: new Date("2026-12-01T09:00:00.000Z"), id: "abc-1" });
        expect(decodeExportCursor("nonsense")).toBeUndefined();
        expect(decodeExportCursor("2026-12-01T09:00:00.000Z_bad id!")).toBeUndefined();
    });

    it("asks one entry more than the page to know whether there is a next one", async () => {
        const entries = [3, 2, 1].map((n) => ({
            id: `e${n}`, ownerUserId: "o", projectId: "p", userId: "o", capability: "forms", filter: {},
            format: "csv" as const, rows: n, sha256: "h", at: new Date(Date.UTC(2026, 11, 1, n)),
        }));
        const limits: number[] = [];
        const register = new ProjectDataExportRegister({
            record: async () => { throw new Error("unused"); },
            listForProject: async (_scope, page) => { limits.push(page.limit); return entries.slice(0, page.limit); },
            listAll: async () => [],
        });
        const page = await register.listForProject(scope, { limit: 2 });
        expect(limits).toEqual([3]);
        expect(page.items.map((item) => item.rows)).toEqual([3, 2]);
        expect(page.nextBefore).toBe(`${entries[1]!.at.toISOString()}_e2`);
    });
});

describe("FormSubjectRequests", () => {
    const submission = {
        id: "s1", ownerUserId: "owner-1", projectId: "project-1", formId: "contatti", publishId: "p", snapshotId: "x",
        fields: { email: "ada@example.com", nome: "Ada" }, privacyNoticeVersion: "1", ipHash: "h", createdAt: at,
    };

    it("finds, exports with a register entry that holds no address, and erases only with a matching confirmation", async () => {
        const recorded: NewProjectDataExportEntry[] = [];
        let erased: string | null = null;
        const requests = new FormSubjectRequests({
            submissions: {
                findByFieldValue: async () => [submission],
                deleteByFieldValue: async (_scope, value) => { erased = value; return 1; },
            },
            register: { record: async (entry) => { recorded.push(entry); return { id: "x", ...entry }; } },
            now: () => at,
        });
        expect((await requests.find(scope, "ada@example.com")).total).toBe(1);
        const file = await requests.exportFile(scope, "ada@example.com");
        expect(JSON.parse(file.body).records[0].data.fields.nome).toBe("Ada");
        expect(recorded[0]).toMatchObject({ capability: "forms-subject", filter: { subject: true }, rows: 1, format: "json" });
        expect(JSON.stringify(recorded[0])).not.toContain("ada@example.com");
        await expect(requests.erase(scope, "ada@example.com", "other@example.com")).rejects.toMatchObject({ code: "FORM_SUBJECT_CONFIRMATION_MISMATCH" });
        expect(erased).toBeNull();
        expect(await requests.erase(scope, "ada@example.com", " ADA@example.com ")).toEqual({ removed: 1 });
        expect(erased).toBe("ada@example.com");
    });
});
