/**
 * Pure display helpers of the project data panel, kept apart from the component so they can be
 * tested without a DOM.
 */

function previewValue(value: unknown): string {
    if (value === null || value === undefined) return "—";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return JSON.stringify(value) ?? "";
}

/** One line, "key: value · key: value", whitespace collapsed, cut to `max` characters. */
export function previewOfData(data: Record<string, unknown>, max = 120): string {
    const text = Object.entries(data)
        .map(([key, value]) => `${key}: ${previewValue(value)}`)
        .join(" · ")
        .replace(/\s+/g, " ")
        .trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function pageCount(total: number, limit: number): number {
    return Math.max(1, Math.ceil(total / Math.max(1, limit)));
}

/** 1-based, inclusive range of the records shown on a page; {0, 0} when there are none. */
export function visibleRange(page: number, limit: number, total: number): { from: number; to: number } {
    if (total <= 0) return { from: 0, to: 0 };
    const from = (page - 1) * limit + 1;
    return { from: Math.min(from, total), to: Math.min(page * limit, total) };
}

export function prettyJson(value: unknown): string {
    return JSON.stringify(value, null, 2);
}

export interface TableColumn {
    key: string;
    label: string;
}

/**
 * Columns of the owner's table for records that carry a flat `row` (form submissions): the declared
 * columns of the selected group (all groups when none is selected), then any other key the rows
 * hold, in first-seen order. Empty when no record has a row: the table then shows one data column.
 */
export function tableColumns(
    groups: ReadonlyArray<{ id: string; columns?: ReadonlyArray<TableColumn> }>,
    groupId: string,
    rows: ReadonlyArray<Record<string, unknown> | undefined>,
): TableColumn[] {
    if (!rows.some(Boolean)) return [];
    const columns: TableColumn[] = [];
    const seen = new Set<string>();
    const add = (column: TableColumn) => {
        if (seen.has(column.key)) return;
        seen.add(column.key);
        columns.push(column);
    };
    for (const group of groups) {
        if (groupId && group.id !== groupId) continue;
        for (const column of group.columns ?? []) add(column);
    }
    for (const row of rows) {
        for (const key of Object.keys(row ?? {})) add({ key, label: key });
    }
    return columns;
}

/** One table cell: text on one line, nested values as JSON, empty values as a dash. */
export function cellText(value: unknown): string {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return JSON.stringify(value) ?? "";
}

/**
 * Inclusive day range from two <input type="date"> values ("YYYY-MM-DD", the owner's local days)
 * as ISO instants: `from` at local midnight, `to` at the last millisecond of its day.
 */
export function localDayRange(fromDay: string, toDay: string): { from?: string; to?: string } {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const range: { from?: string; to?: string } = {};
    if (day.test(fromDay)) range.from = new Date(`${fromDay}T00:00:00`).toISOString();
    if (day.test(toDay)) range.to = new Date(`${toDay}T23:59:59.999`).toISOString();
    return range;
}
