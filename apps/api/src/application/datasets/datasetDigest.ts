import type { DatasetColumnProfile } from "../../domain/entities/AssetEnrichmentTrace";

/**
 * The tabular knowledge digest (docs/specs/DATA_IMPORT_ENGINE.md): what the model reads about a
 * data file instead of its rows. Pure and deterministic; the column profile comes from
 * DatasetRuntime.buildColumnProfile.
 */
/** One line per dataset column: type, range or frequent values, identifier hint (bounded). */
export function describeDatasetColumn(column: DatasetColumnProfile): string {
    const name = column.label || column.key;
    const filled = column.nullRatio > 0 ? `, ${Math.round((1 - column.nullRatio) * 100)}% filled` : "";
    const cut = (value: unknown) => String(value).slice(0, 40);
    if (column.uniqueCandidate && column.valueType === "string") return `${name}: identifier (every row different)`;
    if (column.valueType === "number" && column.min !== undefined && column.min !== null) {
        const median = column.median !== undefined && column.median !== null ? `, median ${column.median}` : "";
        return `${name}: number ${column.min}–${column.max}${median}${filled}`;
    }
    if (column.valueType === "date" && column.min) {
        return `${name}: date ${String(column.min).slice(0, 10)} → ${String(column.max).slice(0, 10)}${filled}`;
    }
    if (column.enumCandidate && column.topValues?.length) {
        return `${name}: category, ${column.distinctCount} values (${column.topValues.map((top) => `${cut(top.value)} ×${top.count}`).join(", ")})${filled}`;
    }
    if (column.valueType === "boolean") return `${name}: yes/no${filled}`;
    const examples = (column.topValues?.map((top) => top.value) ?? column.sampleValues).slice(0, 3).map(cut).join(" · ");
    return `${name}: text, ${column.distinctCount} distinct${examples ? ` (e.g. ${examples})` : ""}${filled}`;
}
