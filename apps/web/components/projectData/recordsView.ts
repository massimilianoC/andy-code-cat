/**
 * Pure helpers of the records editor (RecordsPanel.tsx): what a record is called, how its values
 * go in and out of form inputs, which limits are close, how keys are derived from labels.
 */
import {
    PROJECT_RECORDS_LIMITS,
    RESERVED_RECORD_FIELD_KEYS,
    type ProjectRecordDto,
    type ProjectRecordsOverviewDto,
    type RecordCollectionDefinition,
} from "@andy-code-cat/contracts";

/** Form input values: text inputs hold strings, checkboxes booleans. */
export type RecordFormValues = Record<string, string | boolean>;

export function recordTitle(definition: Pick<RecordCollectionDefinition, "titleField">, record: Pick<ProjectRecordDto, "id" | "data">): string {
    const value = record.data[definition.titleField];
    return typeof value === "string" && value.trim() ? value : record.id.slice(0, 8);
}

export function formValuesOf(definition: Pick<RecordCollectionDefinition, "fields">, record?: Pick<ProjectRecordDto, "data">): RecordFormValues {
    const values: RecordFormValues = {};
    for (const field of definition.fields) {
        const value = record?.data[field.key];
        if (field.type === "boolean") {
            values[field.key] = value === true;
        } else if (field.type === "date" && typeof value === "string") {
            // The date input shows the day; a stored date-time keeps its day.
            values[field.key] = value.slice(0, 10);
        } else {
            values[field.key] = value === undefined ? "" : String(value);
        }
    }
    return values;
}

/**
 * What the form sends: every field of the collection, numbers as numbers when they parse, empty
 * strings as they are (the validation treats them as "no value"). Never a key outside the definition.
 */
export function dataOfFormValues(definition: Pick<RecordCollectionDefinition, "fields">, values: RecordFormValues): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    for (const field of definition.fields) {
        const value = values[field.key];
        if (field.type === "boolean") {
            data[field.key] = value === true;
        } else if (field.type === "number" && typeof value === "string" && value.trim() !== "") {
            const number = Number(value);
            data[field.key] = Number.isFinite(number) ? number : value;
        } else {
            data[field.key] = typeof value === "string" ? value : "";
        }
    }
    return data;
}

export type RecordsLimitName = "collections" | "records" | "bytes";

/** Limits the project has passed the warning share of (PROJECT_DATA_STORE.md §4.5: 80 %). */
export function nearLimits(overview: Pick<ProjectRecordsOverviewDto, "usage" | "limits">): RecordsLimitName[] {
    const share = overview.limits.warnAtShare ?? PROJECT_RECORDS_LIMITS.warnAtShare;
    const near: RecordsLimitName[] = [];
    if (overview.usage.collections >= overview.limits.collectionsPerProject * share) near.push("collections");
    if (overview.usage.records >= overview.limits.recordsPerProject * share) near.push("records");
    if (overview.usage.bytes >= overview.limits.bytesPerProject * share) near.push("bytes");
    return near;
}

function asciiWords(label: string): string[] {
    return label
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
}

/** A field key from its label: camelCase ASCII, starting with a letter, unique among `taken`. */
export function fieldKeyFromLabel(label: string, taken: readonly string[]): string {
    const words = asciiWords(label);
    let key = words.map((word, index) => (index === 0 ? word : word[0]!.toUpperCase() + word.slice(1))).join("").slice(0, 36);
    if (!/^[a-z]/.test(key)) key = `field${key ? key[0]!.toUpperCase() + key.slice(1) : ""}`.slice(0, 36);
    const reserved = new Set<string>([...RESERVED_RECORD_FIELD_KEYS, ...taken]);
    let candidate = key;
    for (let n = 2; reserved.has(candidate); n++) candidate = `${key}${n}`;
    return candidate;
}

/** A collection id from its label: lowercase ASCII with dashes, starting with a letter, unique among `taken`. */
export function collectionIdFromLabel(label: string, taken: readonly string[]): string {
    let id = asciiWords(label).join("-").slice(0, 28);
    if (!/^[a-z]/.test(id)) id = `c-${id}`.replace(/-+$/, "").slice(0, 28);
    let candidate = id;
    for (let n = 2; taken.includes(candidate); n++) candidate = `${id}-${n}`;
    return candidate;
}

export function formatBytes(bytes: number, locale?: string): string {
    if (bytes < 1024) return `${bytes.toLocaleString(locale)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} KB`;
    return `${(bytes / (1024 * 1024)).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
}
