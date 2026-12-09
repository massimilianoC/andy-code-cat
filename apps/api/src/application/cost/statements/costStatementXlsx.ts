/**
 * Excel workbook of a monthly cost statement, one sheet per view: Riepilogo, Progetti, Modelli,
 * Tipi, Kiosk, Giorni, Righe. Amounts are numbers in EUR with a euro number format (totals with two
 * decimals, the rows and their sums with six, so nothing is lost to rounding).
 *
 * Written with SheetJS (`xlsx`), already a dependency of the API for reading spreadsheets
 * (documents/parsers/ExcelParser.ts): no new package, no hand-written OOXML.
 */
import type * as XLSXType from "xlsx";
import { microToCents, microToEur, type CostStatementAmounts, type CostStatementDto } from "@andy-code-cat/contracts";
import { costBasisLabel, kindLabel, lineNames } from "./costStatementLabels";

export const COST_STATEMENT_SHEETS = ["Riepilogo", "Progetti", "Modelli", "Tipi", "Kiosk", "Giorni", "Righe"] as const;

const EUR_2 = '#,##0.00 "€"';
const EUR_6 = '#,##0.000000 "€"';

type Cell = string | number | { eur: number; format: string };

const eur = (micro: number, format = EUR_6): Cell => ({ eur: microToEur(micro), format });

function amountColumns(amounts: CostStatementAmounts): Cell[] {
    return [amounts.txCount, amounts.totalTokens, eur(amounts.providerMicroEur), eur(amounts.infraMicroEur), eur(amounts.markupMicroEur), eur(amounts.totalMicroEur)];
}

const AMOUNT_HEADERS = ["Righe", "Token", "Costo provider", "Infrastruttura", "Margine", "Totale"];

function sheet(XLSX: typeof XLSXType, rows: Cell[][], widths: number[]): XLSXType.WorkSheet {
    const plain = rows.map((row) => row.map((cell) => (typeof cell === "object" ? cell.eur : cell)));
    const worksheet = XLSX.utils.aoa_to_sheet(plain);
    rows.forEach((row, r) => row.forEach((cell, c) => {
        if (typeof cell !== "object") return;
        const ref = XLSX.utils.encode_cell({ r, c });
        const target = worksheet[ref] as XLSXType.CellObject | undefined;
        if (target) target.z = cell.format;
    }));
    worksheet["!cols"] = widths.map((wch) => ({ wch }));
    return worksheet;
}

export async function encodeCostStatementXlsx(statement: CostStatementDto): Promise<Buffer> {
    const XLSX: typeof XLSXType = await import("xlsx");
    const names = lineNames(statement);
    const totals = statement.totals;
    const workbook = XLSX.utils.book_new();

    const summary: Cell[][] = [
        ["Rendiconto costi", ""],
        ["Account", statement.account.email ?? statement.accountId],
        ["Nome", statement.account.name ?? ""],
        ["Id account", statement.accountId],
        ["Periodo", statement.period],
        ["Fuso orario", statement.timeZone],
        ["Dal (UTC)", statement.from],
        ["Al (UTC, escluso)", statement.to],
        ["Stato", statement.status === "closed" ? `chiuso (versione ${statement.version})` : "bozza"],
        ["Chiusura", statement.closedAt ?? `prevista ${statement.closesAt}`],
        ["Hash del contenuto (sha256)", statement.contentHash],
        ["", ""],
        ["Totale da addebitare", { eur: microToCents(totals.totalMicroEur) / 100, format: EUR_2 }],
        ["Totale esatto", eur(totals.totalMicroEur)],
        ["Costo provider", eur(totals.providerMicroEur)],
        ["Infrastruttura", eur(totals.infraMicroEur)],
        ["Margine piattaforma", eur(totals.markupMicroEur)],
        ["Di cui stimato a tariffa fissa", eur(totals.estimatedMicroEur)],
        ["Righe", totals.txCount],
        ["Token", totals.totalTokens],
        ["Immagini", totals.imageCount],
        ["Righe annullate escluse", totals.voidedRowsExcluded],
        ["", ""],
        ["Tariffe applicate (USD→EUR · margine · infrastruttura · righe)", ""],
        ...statement.rates.map((rate): Cell[] => [`${rate.usdToEurRate} · ${rate.platformMarkupPct} · ${rate.infraCostPct}`, rate.txCount]),
    ];
    XLSX.utils.book_append_sheet(workbook, sheet(XLSX, summary, [44, 70]), "Riepilogo");

    XLSX.utils.book_append_sheet(workbook, sheet(XLSX, [
        ["Progetto", "Nome", ...AMOUNT_HEADERS],
        ...statement.byProject.map((line): Cell[] => [line.projectId, names.project(line.projectId), ...amountColumns(line)]),
    ], [26, 36, 8, 12, 16, 16, 16, 16]), "Progetti");

    XLSX.utils.book_append_sheet(workbook, sheet(XLSX, [
        ["Modello", ...AMOUNT_HEADERS],
        ...statement.byModel.map((line): Cell[] => [line.model ?? "(non indicato)", ...amountColumns(line)]),
    ], [44, 8, 12, 16, 16, 16, 16]), "Modelli");

    XLSX.utils.book_append_sheet(workbook, sheet(XLSX, [
        ["Tipo", "Codice", ...AMOUNT_HEADERS],
        ...statement.byKind.map((line): Cell[] => [kindLabel(line.resourceType), line.resourceType, ...amountColumns(line)]),
    ], [30, 22, 8, 12, 16, 16, 16, 16]), "Tipi");

    XLSX.utils.book_append_sheet(workbook, sheet(XLSX, [
        ["Kiosk", "Nome", ...AMOUNT_HEADERS],
        ...statement.byKiosk.map((line): Cell[] => [line.kioskId, names.kiosk(line.kioskId), ...amountColumns(line)]),
    ], [26, 36, 8, 12, 16, 16, 16, 16]), "Kiosk");

    XLSX.utils.book_append_sheet(workbook, sheet(XLSX, [
        ["Giorno", ...AMOUNT_HEADERS],
        ...statement.byDay.map((line): Cell[] => [line.day, ...amountColumns(line)]),
    ], [12, 8, 12, 16, 16, 16, 16]), "Giorni");

    XLSX.utils.book_append_sheet(workbook, sheet(XLSX, [
        ["Data e ora (UTC)", "Giorno", "Transazione", "Progetto", "Nome progetto", "Kiosk", "Nome kiosk", "Ospite kiosk", "Tipo", "Modello",
            "Base di costo", "Token input", "Token output", "Token totali", "Immagini", "Costo provider", "Infrastruttura", "Margine", "Totale"],
        ...statement.rows.map((row): Cell[] => [
            row.createdAt, row.day, row.txId, row.projectId, names.project(row.projectId), row.kioskId ?? "",
            row.kioskId && row.kioskGuest ? names.kiosk(row.kioskId) : "", row.kioskGuest ? "sì" : "no",
            kindLabel(row.resourceType), row.model ?? "", costBasisLabel(row.costBasis),
            row.promptTokens, row.completionTokens, row.totalTokens, row.imageCount,
            eur(row.providerMicroEur), eur(row.infraMicroEur), eur(row.markupMicroEur), eur(row.totalMicroEur),
        ]),
    ], [24, 12, 26, 26, 30, 26, 24, 10, 26, 36, 20, 10, 10, 10, 8, 16, 16, 16, 16]), "Righe");

    workbook.Props = { Title: `Rendiconto costi ${statement.period}`, Author: "Andy" };
    const written = XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
    return Buffer.from(written);
}

