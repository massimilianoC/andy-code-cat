import { describe, expect, it } from "vitest";
import { FormsProjectDataCapability } from "../FormsProjectDataCapability";
import { ManageProjectData } from "../../projectData/ManageProjectData";
import { ProjectDataRegistry } from "../../projectData/ProjectDataRegistry";
import { CSV_BOM } from "../../projectData/projectDataCsv";
import type { FormSubmission } from "../../../domain/entities/FormSubmission";

const scope = { ownerUserId: "owner-1", projectId: "project-1" };
const at = new Date("2026-12-01T09:00:00.000Z");

function submission(id: string, fields: FormSubmission["fields"]): FormSubmission {
    return { id, ...scope, formId: "contatti", publishId: "pub", snapshotId: "snap-1", fields, privacyNoticeVersion: "2", ipHash: "h", createdAt: at };
}

const stored = [
    submission("s1", { nome: "Ada", email: "ada@example.com", messaggio: "Torta; sabato" }),
    submission("s2", { email: "luca@example.com", nome: "Luca" }),
];

function capability(emails?: ConstructorParameters<typeof FormsProjectDataCapability>[0]["emails"]) {
    return new FormsProjectDataCapability({
        submissions: {
            groups: async () => [{ formId: "contatti", records: 2, lastWriteAt: at }],
            list: async () => ({ items: stored, total: stored.length }),
            listNewest: async () => stored,
            deleteById: async () => false,
            deleteMany: async () => 0,
        } as never,
        deployments: { findActiveByProjectId: async () => ({ userId: "owner-1", snapshotId: "snap-1" }) as never },
        snapshots: {
            findById: async () => ({
                serviceManifest: {
                    forms: [{
                        id: "contatti",
                        title: "Contatti",
                        steps: [
                            { id: "chi", title: "Chi", fields: [{ id: "nome", label: "Nome" }, { id: "email", label: "E-mail" }] },
                            { id: "cosa", title: "Cosa", fields: [{ id: "messaggio", label: "Messaggio" }] },
                        ],
                    }],
                },
            }) as never,
        },
        limits: { quota: { maxPerForm: 10, maxPerProject: 10, maxBytesPerProject: 1000 }, retentionDays: 365 } as never,
        emails,
    });
}

describe("form submissions as a table", () => {
    it("declares the form's fields as columns, in form order", async () => {
        const [group] = await capability().groups(scope);
        if (!group) throw new Error("no group");
        expect(group.label).toBe("Contatti");
        expect(group.columns).toEqual([
            { key: "nome", label: "Nome" },
            { key: "email", label: "E-mail" },
            { key: "messaggio", label: "Messaggio" },
        ]);
    });

    it("lists each submission with a flat row next to the stored shape", async () => {
        const manage = new ManageProjectData(new ProjectDataRegistry([capability()]));
        const page = await manage.list(scope, "forms", { page: 1, limit: 50 });
        expect(page.items[0]!.row).toEqual({ nome: "Ada", email: "ada@example.com", messaggio: "Torta; sabato", privacyNoticeVersion: "2" });
        expect(page.items[0]!.data.fields).toEqual({ nome: "Ada", email: "ada@example.com", messaggio: "Torta; sabato" });
    });

    it("exports CSV with one column per field, in form order, separated by ';' when asked", async () => {
        const manage = new ManageProjectData(new ProjectDataRegistry([capability()]));
        const file = await manage.exportFile(scope, "forms", { format: "csv", groupId: "contatti", separator: "semicolon" }, at);
        const lines = file.body.slice(CSV_BOM.length).trimEnd().split("\r\n");
        expect(lines).toEqual([
            "id;group;createdAt;nome;email;messaggio;privacyNoticeVersion",
            's1;contatti;2026-12-01T09:00:00.000Z;Ada;ada@example.com;"Torta; sabato";2',
            "s2;contatti;2026-12-01T09:00:00.000Z;Luca;luca@example.com;;2",
        ]);
    });

    it("keeps the stored shape in the JSON export", async () => {
        const manage = new ManageProjectData(new ProjectDataRegistry([capability()]));
        const file = await manage.exportFile(scope, "forms", { format: "json" }, at);
        const document = JSON.parse(file.body) as { records: Array<{ data: { fields: unknown }; row?: unknown }> };
        expect(document.records[0]!.data.fields).toEqual({ nome: "Ada", email: "ada@example.com", messaggio: "Torta; sabato" });
        expect(document.records[0]!.row).toBeUndefined();
    });

    it("shows the owner's notice e-mail of each submission: status, time and masked address", async () => {
        const asked: Array<{ owner: string; keys: string[] }> = [];
        const manage = new ManageProjectData(new ProjectDataRegistry([capability({
            deliveriesByKeys: async (owner, keys) => {
                asked.push({ owner, keys });
                return [{ idempotencyKey: "form-submission:s1", status: "sent", toMasked: "o***@example.com", sentAt: new Date("2026-12-01T09:00:05.000Z") }];
            },
        })]));
        const page = await manage.list(scope, "forms", { page: 1, limit: 50 });
        expect(asked).toEqual([{ owner: "owner-1", keys: ["form-submission:s1", "form-submission:s2"] }]);
        expect(page.items[0]!.data.ownerEmail).toEqual({ status: "sent", at: "2026-12-01T09:00:05.000Z", to: "o***@example.com" });
        expect(page.items[0]!.row!.ownerEmail).toBe("sent 2026-12-01T09:00:05.000Z o***@example.com");
        // No e-mail for this one (notices off, or sent before the feature): no column value.
        expect(page.items[1]!.row!.ownerEmail).toBeUndefined();
    });

    it("lists the submissions even when the e-mail log cannot be read", async () => {
        const manage = new ManageProjectData(new ProjectDataRegistry([capability({ deliveriesByKeys: async () => { throw new Error("down"); } })]));
        const page = await manage.list(scope, "forms", { page: 1, limit: 50 });
        expect(page.items).toHaveLength(2);
        expect(page.items[0]!.data.ownerEmail).toBeUndefined();
    });
});
