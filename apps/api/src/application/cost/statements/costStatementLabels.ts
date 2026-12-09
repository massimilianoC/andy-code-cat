/**
 * Italian labels of the statement exports (CSV, XLSX). The web page has its own, through i18n.
 * A type the table does not know is written as its code: never dropped, never guessed.
 */
import type { CostStatementDto } from "@andy-code-cat/contracts";

const KIND_LABELS: Record<string, string> = {
    "llm.chat": "Chat AI",
    "llm.preprompt": "Preparazione prompt",
    "llm.prompt_opt": "Ottimizzazione prompt",
    "llm.template_draft": "Bozza template",
    "llm.embedding": "Embedding",
    "llm.background": "Generazione (in background)",
    "llm.didactic.knowledge": "Didattica: schede",
    "llm.didactic.ask": "Didattica: domande",
    "image.gen": "Immagini generate",
    "image.prompt_opt": "Ottimizzazione prompt immagine",
    "image.suggest": "Suggerimento immagine",
    "video.gen": "Video generati",
    "compute.task": "Elaborazione",
    "compute.gpu": "GPU locale",
    "compute.lambda": "Funzione cloud",
    "compute.storage": "Archiviazione",
    "platform.export": "Export",
    "platform.domain": "Dominio",
    "platform.event": "Evento piattaforma",
    "platform.fixed": "Costo fisso",
};

export function kindLabel(resourceType: string): string {
    return KIND_LABELS[resourceType] ?? resourceType;
}

export function costBasisLabel(basis: string | null): string {
    if (basis === "provider") return "addebito del provider";
    if (basis === "price-table") return "listino del modello";
    if (basis === "estimate") return "stima a tariffa fissa";
    return "non indicata";
}

/** Display names of the statement's projects and kiosks, a deleted one marked as such. */
export function lineNames(statement: Pick<CostStatementDto, "byProject" | "byKiosk">): { project(id: string): string; kiosk(id: string): string } {
    const label = (line: { name: string | null; deleted: boolean } | undefined) => {
        const name = line?.name ?? "";
        if (!line || line.deleted) return name ? `${name} (eliminato)` : "(eliminato)";
        return name;
    };
    const projects = new Map(statement.byProject.map((line) => [line.projectId, line]));
    const kiosks = new Map(statement.byKiosk.map((line) => [line.kioskId, line]));
    return {
        // A guest row's project is not among the account's own lines: its name is that of the kiosk line.
        project: (id) => (projects.has(id) ? label(projects.get(id)) : ""),
        kiosk: (id) => label(kiosks.get(id)),
    };
}
