export type EnrichmentAssetKind =
    | "pdf"
    | "docx"
    | "rtf"
    | "odt"
    | "txt"
    | "md"
    | "html"
    | "xlsx"
    | "csv"
    | "pptx"
    | "image_raster"
    | "image_svg"
    | "unknown";

export type EnrichmentStatus = "pending" | "ready" | "failed" | "skipped";

// ── Provenance ─────────────────────────────────────────────────────────────

export interface EnrichmentProvenance {
    traceVersion: number;
    enrichmentStatus: EnrichmentStatus;
    enrichedAt: Date | null;
    processingMs: number | null;
    parserName: string;
    parserVersion: string;
    llmProvider: string | null;
    llmModel: string | null;
    llmTokensUsed: number | null;
    llmCostEur: number | null;
    errorMessage: string | null;
}

// ── Document track ────────────────────────────────────────────────────────

export interface DocumentTextLayer {
    wordCount: number;
    charCount: number;
    languageHint: string;
    pageCount: number | null;
    sectionCount: number | null;
    extractedTextSnippet: string;
    fullTextStored: boolean;
}

export type DocumentTypeHint =
    | "brochure"
    | "landing_copy"
    | "product_sheet"
    | "menu"
    | "faq"
    | "press_release"
    | "case_study"
    | "specification"
    | "cv_resume"
    | "report"
    | "generic_document"
    | "unknown";

export interface DocumentBrief {
    documentType: DocumentTypeHint;
    detectedTitle: string | null;
    detectedBrandName: string | null;
    /** 2–3 sentence overview of what this document is and its main purpose. */
    purposeSentence: string;
    /** 3–5 sentence analytical summary of the document's content and arguments. */
    contentSummary: string;
    /** The main argument, value proposition, or central thesis of the document. */
    mainArgumentOrValue: string | null;
    /** Description of the document's structure (sections, layout, flow). */
    structureSummary: string | null;
    keyMessages: string[];
    toneLabel: string;
    targetAudience: string | null;
    ctaText: string | null;
    primaryTopics: string[];
    contentLanguage: string;
    suggestedStyleRole: string;
}

// ── Image track ───────────────────────────────────────────────────────────

export interface ImageColorPalette {
    dominantHex: string[];
    dominantNames: string[];
    backgroundTone: "light" | "dark" | "mixed" | "unknown";
    accentColor: string | null;
    paletteLabel: string;
}

export interface ImageVisualAnalysis {
    sceneDescription: string;
    detectedObjects: string[];
    detectedThemes: string[];
    moodLabel: string;
    moodScore: number | null;
    visualComplexity: "minimal" | "moderate" | "complex" | "unknown";
    compositionType: string | null;
}

export type ImageCategory =
    | "photograph"
    | "illustration"
    | "logo"
    | "icon"
    | "screenshot"
    | "diagram"
    | "infographic"
    | "texture_pattern"
    | "typographic"
    | "abstract"
    | "unknown";

export interface ImageDesignSignals {
    imageCategory: ImageCategory;
    hasText: boolean;
    detectedTextSnippet: string | null;
    hasLogo: boolean;
    hasPeople: boolean;
    hasProduct: boolean;
    layoutStyle: string | null;
    aspectRatioLabel: string | null;
    suggestedWebUse: string[];
    suggestedStyleRole: string;
}

// ── Structured data (spreadsheets, presentations) ────────────────────────

export interface StructuredSheetData {
    name: string;
    rowCount: number;
    columnHeaders: string[];
    columnTypes: string[];
    sampleRows: string[][];
    csvBlock: string;
}

export interface StructuredSlideData {
    index: number;
    title: string | null;
    body: string;
}

export type DatasetColumnValueType = "string" | "number" | "boolean" | "date" | "unknown";

export interface DatasetColumnProfile {
    key: string;
    label: string;
    valueType: DatasetColumnValueType;
    nonNullCount: number;
    nullCount: number;
    nullRatio: number;
    distinctCount: number;
    sampleValues: string[];
    min?: number | string | null;
    max?: number | string | null;
    mean?: number | null;
    sum?: number | null;
    /** Numbers: the middle value of the profiled rows. */
    median?: number | null;
    /** Text and boolean columns: the most frequent values with their counts (top 5). */
    topValues?: Array<{ value: string; count: number }>;
    /** Few distinct values repeated across rows: a category (an enum field candidate). */
    enumCandidate?: boolean;
    /** Every row has a different, non-empty value: an identifier (a record key candidate). */
    uniqueCandidate?: boolean;
}

export interface DatasetTableProfile {
    name: string;
    sourceFormat: "csv" | "xlsx" | "json" | "xml" | "sql";
    rowCount: number;
    columnCount: number;
    columns: DatasetColumnProfile[];
    sampleHeaders: string[];
    sampleRows: string[][];
    notes?: string[];
}

export interface DatasetFactsEnvelope {
    rowCount: number;
    columnCount: number;
    numericColumnCount: number;
    categoricalColumnCount: number;
    booleanColumnCount: number;
    dateColumnCount: number;
    supportedAggregations: Array<"count" | "sum" | "avg" | "min" | "max" | "distinct_count" | "top_values">;
}

export interface DatasetLlmAppendix {
    analyticalSummary: string;
    keySignals: string[];
    suggestedQuestions: string[];
    cautions: string[];
}

export interface DatasetStructuredData {
    sourceFormat: "csv" | "xlsx" | "json" | "xml" | "sql";
    tables: DatasetTableProfile[];
    facts: DatasetFactsEnvelope;
    limitations?: string[];
    llmAppendix?: DatasetLlmAppendix;
}

export interface StructuredDataPayload {
    kind: "spreadsheet" | "presentation" | "table" | "dataset";
    sheets?: StructuredSheetData[];
    slides?: StructuredSlideData[];
    dataset?: DatasetStructuredData;
}

// ── Top-level trace ───────────────────────────────────────────────────────

export interface AssetEnrichmentTrace {
    assetId: string;
    projectId: string;
    userId: string;
    assetKind: EnrichmentAssetKind;

    provenance: EnrichmentProvenance;

    textLayer: DocumentTextLayer | null;
    documentBrief: DocumentBrief | null;
    structuredData: StructuredDataPayload | null;

    colorPalette: ImageColorPalette | null;
    visualAnalysis: ImageVisualAnalysis | null;
    designSignals: ImageDesignSignals | null;

    distilledTitle: string;
    distilledSummary: string;
    distilledTags: string[];
    distilledColors: string[];

    /**
     * Pre-rendered Layer D fragment for this asset.
     *
     * Computed deterministically by `renderAssetLayerDFragment()` whenever the trace is
     * built or updated, so every downstream injection point (VibePrefill, OptimizePrompt,
     * Project Mode generation) reuses the SAME text without recomputing per call.
     *
     * Treat as null when the trace is freshly built by an older code path that didn't
     * populate this field — the renderer falls back to in-memory rendering in that case.
     */
    renderedFragment: string | null;
}

export const CURRENT_TRACE_VERSION = 2;
