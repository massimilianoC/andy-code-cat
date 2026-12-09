/**
 * CSV of a monthly cost statement: one line per ledger row, then a total line.
 *
 * Same conventions as the project data export (projectDataCsv.ts, whose cell encoder is reused):
 * `;` separator, CRLF line endings, a UTF-8 byte order mark, quoting and formula-injection guard on
 * text cells. Amounts are written in EUR with six decimals and a decimal comma, what a spreadsheet
 * set to Italian reads as a number when the separator is `;`.
 */
import { formatMicroEur, type CostStatementDto } from "@andy-code-cat/contracts";
import { CSV_BOM, csvTextCell } from "../../projectData/projectDataCsv";
import { costBasisLabel, kindLabel, lineNames } from "./costStatementLabels";

const SEPARATOR = ";";

const HEADER = [
    "Data e ora (UTC)", "Giorno", "Transazione", "Progetto", "Nome progetto", "Kiosk", "Nome kiosk", "Ospite kiosk",
    "Tipo", "Modello", "Base di costo", "Token input", "Token output", "Token totali", "Immagini",
    "Costo provider EUR", "Infrastruttura EUR", "Margine EUR", "Totale EUR",
];

function amount(micro: number): string {
    return formatMicroEur(micro, 6, ",");
}

export function encodeCostStatementCsv(statement: CostStatementDto): string {
    const text = (value: string) => csvTextCell(value, SEPARATOR);
    const names = lineNames(statement);
    const lines = [HEADER.map(text).join(SEPARATOR)];
    for (const row of statement.rows) {
        lines.push([
            text(row.createdAt),
            text(row.day),
            text(row.txId),
            text(row.projectId),
            text(names.project(row.projectId)),
            text(row.kioskId ?? ""),
            text(row.kioskId && row.kioskGuest ? names.kiosk(row.kioskId) : ""),
            row.kioskGuest ? "sì" : "no",
            text(kindLabel(row.resourceType)),
            text(row.model ?? ""),
            text(costBasisLabel(row.costBasis)),
            String(row.promptTokens),
            String(row.completionTokens),
            String(row.totalTokens),
            String(row.imageCount),
            amount(row.providerMicroEur),
            amount(row.infraMicroEur),
            amount(row.markupMicroEur),
            amount(row.totalMicroEur),
        ].join(SEPARATOR));
    }
    const totals = statement.totals;
    lines.push([
        text("Totale"), "", text(statement.period), "", "", "", "", "", "", "", "",
        "", "", String(totals.totalTokens), String(totals.imageCount),
        amount(totals.providerMicroEur), amount(totals.infraMicroEur), amount(totals.markupMicroEur), amount(totals.totalMicroEur),
    ].join(SEPARATOR));
    return CSV_BOM + lines.join("\r\n") + "\r\n";
}
