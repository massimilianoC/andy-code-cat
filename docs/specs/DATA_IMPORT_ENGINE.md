# Data import engine — tabular knowledge digest and the dataset SDK

**Status:** phase 1–2 implemented (2026-12-01); phases 3–5 planned.
**Supersedes:** `PUBLISHED_DATASET_BINDINGS_SPEC.md` (retired) (publish-time dataset bindings, never wired
end to end, removed) and the superadmin "experimental data dashboard" (removed).

## 1. What it is

A data file the owner uploads to a project's MEDIA — CSV, Excel (XLSX/XLS), JSON, XML, SQL dump —
goes through the **same attachment enrichment flow** as PDFs, Word files and images
(`projectAssetRoutes.ts` upload → `AssetEnrichmentPipeline.enrich` → `enrichDocument`). There is no
vector embedding: "embedding" means a compact, deterministic **digest** of the data that the model
reads in place of the rows.

| Step | Code | Output |
|---|---|---|
| Parse and normalise | `application/datasets/DatasetRuntime.ts` (`normalizeDatasetBuffer`) | tables of typed rows (string, number, boolean, date) |
| Profile | `buildTableProfile` / `buildColumnProfile` | per column: type, filled ratio, distinct count, min/max/mean/sum/**median**, date range, **top values with counts**, **category (enum) candidate**, **identifier candidate**; 10 sample rows **spread over the table** |
| Digest line | `application/datasets/datasetDigest.ts` (`describeDatasetColumn`) | one line per column, e.g. `prezzo: number 3.2–24.5, median 18` |
| Brief (LLM) | `DocumentBriefExtractor.extractDocumentBrief` | purpose, summary, key messages (as for every document) |
| Analytical synthesis (LLM) | `extractDatasetAppendix` | summary, signals, questions, cautions — **only from 200 rows** (`DATASET_APPENDIX_MIN_ROWS`); below, the digest says it all |
| Stored | `asset.enrichmentTrace.structuredData.dataset`, `renderedFragment` | read by every generation flow |
| Shown | MEDIA → asset card → "Dati estratti" (`AssetDatasetDigest.tsx`) | what the model reads, for the owner |

**Bounds.** 200,000 rows read per sheet (`DATASET_PARSE_MAX_ROWS`, also the Excel text parser),
profile on at most 50,000 rows spread over the table (`DATASET_PROFILE_MAX_ROWS`, noted in the
table's notes), 60 columns, 12 column lines and 3 sample rows per table in the prompt fragment,
2 tables per file; the Layer D budget is shared by the project's assets (21,000 chars, 5 assets).
Full rows are never sent by the normal path.

**Fixed with phase 1 (2026-12-01).** `xlsx` 0.18.5 (prototype pollution, ReDoS) replaced by the
vendor's 0.20.3; no row bound (a 20 MB upload was profiled whole); `Math.min(...values)` overflowing
the stack on 100k+ values (the dataset then silently fell back to a raw text block); numeric ids
typed as dates (`Date.parse("12345")`); spreadsheet dates shifted to the previous day east of
UTC (local midnight converted with `toISOString`); SQL dumps accepted at upload but never enriched;
the same dataset facts written twice in Layer D (the separate "Structured data appendix" is gone).

## 2. When the digest is worth it

| Data | Best use |
|---|---|
| Up to ~30 rows × 8 columns (price list, timetable, menu) | the sample is the data: the model may write it in the page or seed a record collection (seed ≤ 24) |
| ~30 – 5,000 rows (catalogue, listings, dashboard) | digest + a runtime reference to the data (phase 3): the page is designed on the digest, the rows are read at run time |
| Over 5,000 rows | digest only; queries on the server, or refused |
| JSON/XML configuration files, data-less brochure sites | not useful: the brief is enough |

## 3. Planned: the dataset SDK (phases 3–5)

Goal: the model reuses an uploaded table **by reference** instead of copying rows into HTML or
JS; the platform's SDK reads and renders it; the data travels as a file of the artifact payload.

- **Base: `Andy.data`** (`packages/contracts/src/siteData.ts`, ANDY_RUNTIME.md §8) — same markers
  (`data-andy-list`, `data-andy-field`, `data-andy-sort`, `data-andy-where-*`), same query
  semantics — with a new **read-only source kind "dataset"**, distinct from owner-edited record
  collections (whose limits, required title field and approval flow do not fit an imported table).
- **Contract:** the prompt gets the dataset's schema and digest next to `ANDY_DATA_PROMPT_BLOCK`
  and writes `data-andy-list='ds-<id>'`; `AndyDataRuntimeConfig` gains
  `datasets: [{ id, file, fields }]`; the module fetches `data/<id>.json` lazily and serves it
  through the existing local transport (client-side sort, filter, pagination).
- **Payload:** publish writes `data/<id>.json` next to `index.html` (the `/p/{id}/data/{file}`
  serving path is kept for this); the ZIP export puts it under `site/data/` (the root `data/` of
  the ZIP is the private dump of project data and is never uploaded).
- **Limits:** ≤ 5,000 rows and ≤ 1 MB per dataset, ≤ 12 published columns; larger data stays
  server-side.
- **Risks and rules:** personal data in a spreadsheet must never become public by accident — a
  dataset is published only after the owner approves it with an explicit column allow-list (as
  the `made_public` approval of record collections); a content hash stamps each copy so a
  re-upload regenerates it at the next publish; payload size is bounded as above.
- **Phases:** 3 — read-only dataset source for preview (inline) and publish (file); 4 — the ZIP
  copy under `site/data/`; 5 — optional "import into DATI" that copies a dataset into a record
  collection on the server, never through the model, for data the owner wants to edit.
