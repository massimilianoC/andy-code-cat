import { PROJECT_DATA_EXPORT_MAX_RECORDS } from "@andy-code-cat/contracts";
import type { ProjectDataRecord, ProjectDataScope } from "../../domain/projectData/ProjectDataCapability";
import type { ProjectDataRegistry } from "./ProjectDataRegistry";

/** What one capability contributed to the dump. */
export interface ProjectDataDumpEntry {
    capability: string;
    label: string;
    /** Path of its file inside the ZIP; also the MongoDB collection name it imports into. */
    file: string;
    collection: string;
    exported: number;
    total: number;
    truncated: boolean;
}

export interface ProjectDataDump {
    /** ZIP path → content, all under data/. */
    files: Record<string, string>;
    entries: ProjectDataDumpEntry[];
}

/** One MongoDB Extended JSON (v2, relaxed) document per line: what `mongoimport` reads by default. */
function toImportLine(record: ProjectDataRecord): string {
    return JSON.stringify({
        _id: record.id,
        groupId: record.groupId,
        createdAt: { $date: record.createdAt.toISOString() },
        data: record.data,
    });
}

/** Capability ids are code constants; this keeps the file and collection names safe regardless. */
function collectionName(capabilityId: string): string {
    return capabilityId.replace(/[^A-Za-z0-9_-]+/g, "_") || "data";
}

function readme(entries: ProjectDataDumpEntry[], exportedAt: Date, noticeVersion: string): string {
    const rows = entries.map((entry) =>
        `| \`${entry.file}\` | ${entry.label} | ${entry.exported}${entry.truncated ? ` di ${entry.total} (solo i più recenti)` : ""} |`);
    const commands = entries.map((entry) =>
        `mongoimport --uri "$MONGODB_URI" --collection ${entry.collection} --file ${entry.file}`);
    const truncated = entries.filter((entry) => entry.truncated);
    return `# Dati del progetto

Esportati il ${exportedAt.toISOString()} insieme al sito. Il pacchetto viene ricalcolato a ogni export:
questi file contengono i dati presenti in quel momento.

| File | Tipo di dato | Record |
|---|---|---|
${rows.join("\n")}
${truncated.length > 0 ? `
**Attenzione:** per ${truncated.map((entry) => entry.label).join(", ")} sono inclusi solo i ${PROJECT_DATA_EXPORT_MAX_RECORDS} record più recenti.
Gli altri restano nella piattaforma (pannello Dati del progetto).
` : ""}
## Importazione in MongoDB

Ogni file contiene un documento per riga in MongoDB Extended JSON (date come \`{"$date": …}\`).
Con [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/mongoimport/):

\`\`\`bash
export MONGODB_URI="mongodb://localhost:27017/mio-sito"
${commands.join("\n")}
\`\`\`

Ogni documento ha \`_id\` (id del record nella piattaforma), \`groupId\` (il modulo o la classifica di
provenienza), \`createdAt\` e \`data\` (il contenuto). Reimportare lo stesso file sulla stessa collezione
dà errori di chiave duplicata: aggiungi \`--mode upsert\` per aggiornare.

## Responsabilità sui dati

Esportando questi dati hai dichiarato (versione ${noticeVersion}) di assumere, come titolare del
trattamento, la responsabilità della loro gestione: conservazione sicura, uso conforme all'informativa
mostrata a chi li ha inviati, risposta alle richieste degli interessati e cancellazione quando non più
necessari. Possono contenere dati personali (per esempio i contenuti dei moduli).
`;
}

/**
 * A MongoDB-importable dump of every capability in the registry, built from the same port the data
 * panel uses — so a capability added to the registry is in the dump without further wiring.
 */
export async function buildProjectDataDump(
    registry: ProjectDataRegistry,
    scope: ProjectDataScope,
    input: { exportedAt: Date; noticeVersion: string },
): Promise<ProjectDataDump> {
    const files: Record<string, string> = {};
    const entries: ProjectDataDumpEntry[] = [];
    for (const capability of registry.capabilities) {
        const [records, groups] = await Promise.all([
            capability.exportRecords(scope, undefined, PROJECT_DATA_EXPORT_MAX_RECORDS),
            capability.groups(scope),
        ]);
        const exported = records.slice(0, PROJECT_DATA_EXPORT_MAX_RECORDS);
        const total = groups.reduce((acc, group) => acc + group.records, 0);
        const collection = collectionName(capability.id);
        const file = `data/${collection}.json`;
        files[file] = exported.map(toImportLine).join("\n") + (exported.length > 0 ? "\n" : "");
        entries.push({
            capability: capability.id,
            label: capability.label,
            file,
            collection,
            exported: exported.length,
            total: Math.max(total, exported.length),
            truncated: total > exported.length,
        });
    }
    files["data/manifest.json"] = JSON.stringify({
        exportedAt: input.exportedAt.toISOString(),
        dataResponsibilityNoticeVersion: input.noticeVersion,
        format: "mongodb-extended-json-lines",
        capabilities: entries,
    }, null, 2);
    files["data/README.md"] = readme(entries, input.exportedAt, input.noticeVersion);
    return { files, entries };
}
