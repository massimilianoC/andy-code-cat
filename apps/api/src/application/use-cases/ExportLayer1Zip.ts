import { SITE_POLICY_EXPORT_FILE } from "@andy-code-cat/contracts";
import { siteLegalFactsOf } from "../legal/siteLegalFacts";
import { renderSiteLegalPage } from "../legal/siteLegalPage";
import type { ProjectDataExportRegister } from "../projectData/exportRegister";
import archiver from "archiver";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import jwt from "jsonwebtoken";
import type { ExportRecord, AssetPlaceholder } from "../../domain/entities/ExportRecord";
import type { ExportRepository } from "../../domain/repositories/ExportRepository";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { ConversationRepository } from "../../domain/repositories/ConversationRepository";
import type { Message } from "../../domain/entities/Conversation";
import type { LocalFileStorage } from "../../infra/storage/LocalFileStorage";
import { buildFullDoc, captureHtml } from "../../infra/capture/PuppeteerCaptureService";
import { env } from "../../config";
import { assertNoUnresolvedMediaPlaceholders, UnresolvedMediaPlaceholderError } from "../media/assertResolvedMediaPlaceholders";
import { SystemNotifier } from "../services/SystemNotifier";
import type { ProjectFormSettings } from "../../domain/entities/Project";
import { prepareArtifactServices } from "../platform-runtime/prepareArtifactServices";
import { assertGeneratedJavaScriptSyntax } from "../artifacts/generatedJavaScriptSyntax";
import { assertArtifactConformance } from "../artifacts/checkArtifactConformance";
import type { ProjectDataRegistry } from "../projectData/ProjectDataRegistry";
import { buildProjectDataDump, type ProjectDataDump } from "../projectData/projectDataDump";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { ExportDataSummary } from "../../domain/entities/ExportRecord";
import type { FormDefinitionV1 } from "@andy-code-cat/contracts";
import { buildKitServerSource, buildKitSiteConfig, KIT_FORMS_FILE, KIT_STATE_FILE } from "../exportKit/kitServer";

/** What an export with the project's data needs: the capabilities to dump, and where the declaration is recorded. */
export interface ExportDataDependencies {
    registry: ProjectDataRegistry;
    projects: Pick<ProjectRepository, "recordDataExportResponsibility">;
    /** Export register: a ZIP that carries project data is recorded like any other data export. */
    register?: Pick<ProjectDataExportRegister, "record">;
}

// ---------------------------------------------------------------------------
// Post-processor: separates inline CSS/JS from HTML artifacts
// ---------------------------------------------------------------------------
interface ProcessedArtifacts {
    html: string;
    css: string;
    js: string;
    placeholders: AssetPlaceholder[];
}

function extractInlineCss(html: string): { html: string; extracted: string } {
    const blocks: string[] = [];
    const cleaned = html.replace(/<style(?:[^>]*)>([\s\S]*?)<\/style>/gi, (_match, content: string) => {
        const trimmed = content.trim();
        if (trimmed) blocks.push(trimmed);
        return "";
    });
    return { html: cleaned, extracted: blocks.join("\n\n") };
}

function extractInlineJs(html: string): { html: string; extracted: string } {
    const blocks: string[] = [];
    // Only match <script> without a src attribute (inline scripts)
    const cleaned = html.replace(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi, (_match, content: string) => {
        const trimmed = content.trim();
        if (trimmed) blocks.push(trimmed);
        return "";
    });
    return { html: cleaned, extracted: blocks.join("\n\n") };
}

function stripMetaCsp(html: string): string {
    return html.replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, "");
}

function joinUniqueBlocks(...parts: string[]): string {
    const unique: string[] = [];
    const seen = new Set<string>();

    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const key = trimmed.replace(/\s+/g, " ").trim();
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(trimmed);
    }

    return unique.join("\n\n");
}

function ensureLinkTag(html: string): string {
    const linkTag = '<link rel="stylesheet" href="style.css">';
    if (html.includes('href="style.css"')) return html;
    return html.replace(/<\/head>/i, `  ${linkTag}\n</head>`);
}

function ensureScriptTag(html: string): string {
    const scriptTag = '<script src="script.js"></script>';
    if (html.includes('src="script.js"')) return html;
    return html.replace(/<\/body>/i, `  ${scriptTag}\n</body>`);
}

function detectPlaceholders(html: string, css: string): AssetPlaceholder[] {
    const placeholders: AssetPlaceholder[] = [];

    // Empty or placeholder-like img src
    const imgRe = /<img[^>]+src=["']([^"']*)["'][^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = imgRe.exec(html)) !== null) {
        const src = m[1];
        if (!src || /placeholder/i.test(src) || src.startsWith("data:") === false && src === "") {
            placeholders.push({
                path: `assets/placeholder-${placeholders.length + 1}.jpg`,
                usedIn: "<img> in HTML",
                recommendedSize: "1200x800px",
            });
        }
    }

    // CSS replace comments
    const replaceCommentRe = /\/\*\s*replace:\s*([^*]+)\*\//gi;
    while ((m = replaceCommentRe.exec(css)) !== null) {
        placeholders.push({
            path: `assets/replace-${placeholders.length + 1}`,
            usedIn: `CSS comment: ${m[1]!.trim()}`,
        });
    }

    // Empty url() in CSS
    const emptyUrlRe = /url\(["']?\s*["']?\)/gi;
    while ((m = emptyUrlRe.exec(css)) !== null) {
        placeholders.push({
            path: `assets/placeholder-${placeholders.length + 1}.jpg`,
            usedIn: "CSS url() empty value",
        });
    }

    // Deduplicate by path
    const seen = new Set<string>();
    return placeholders.filter((p) => {
        if (seen.has(p.path)) return false;
        seen.add(p.path);
        return true;
    });
}

function postProcess(artifacts: { html: string; css: string; js: string }): ProcessedArtifacts {
    let { html, css, js } = artifacts;

    html = stripMetaCsp(html);

    // Extract inline blocks
    const { html: htmlNoCss, extracted: extractedCss } = extractInlineCss(html);
    html = htmlNoCss;
    const { html: htmlNoJs, extracted: extractedJs } = extractInlineJs(html);
    html = htmlNoJs;

    // If the dedicated field is already populated it is the canonical source —
    // the LLM also embeds the same content inline in HTML for iframe preview,
    // so merging would produce duplicate declarations. Fall back to extracted
    // content only when the dedicated field is empty.
    css = css.trim() ? css.trim() : joinUniqueBlocks(extractedCss);
    js = js.trim() ? js.trim() : joinUniqueBlocks(extractedJs);

    // Ensure separated file references exist in HTML
    if (css.trim()) html = ensureLinkTag(html);
    if (js.trim()) html = ensureScriptTag(html);

    const placeholders = detectPlaceholders(html, css);

    return { html: html.trim(), css: css.trim(), js: js.trim(), placeholders };
}

// ---------------------------------------------------------------------------
// README generator
// ---------------------------------------------------------------------------

/**
 * Renders the chat history section for the README.
 * Shows only user prompts and assistant summaries — no artifacts, no raw JSON.
 */
function renderChatHistorySection(messages: Message[]): string {
    const relevant = messages.filter(
        (m) => m.role === "user" || m.role === "assistant"
    );
    if (relevant.length === 0) return "";

    const lines: string[] = ["## Storia della Conversazione", ""];
    let turnIndex = 0;

    for (const msg of relevant) {
        if (msg.role === "user") {
            turnIndex++;
            const ts = msg.timestamp
                ? new Date(msg.timestamp).toLocaleString("it-IT", {
                    dateStyle: "short",
                    timeStyle: "short",
                })
                : "";
            lines.push(`### ${turnIndex}. Prompt utente${ts ? ` — ${ts}` : ""}`);
            lines.push("");
            lines.push(msg.content.trim());
            lines.push("");
        } else {
            // assistant: prefer structured chat fields to avoid including raw artifacts in content
            const structured = (msg.metadata as (typeof msg.metadata) & {
                chatStructured?: { summary: string; bullets?: string[]; nextActions?: string[] };
            })?.chatStructured;

            lines.push(`#### Risposta agente`);
            lines.push("");

            if (structured) {
                lines.push(structured.summary.trim());
                if (structured.bullets?.length) {
                    lines.push("");
                    for (const b of structured.bullets) lines.push(`- ${b}`);
                }
                if (structured.nextActions?.length) {
                    lines.push("");
                    lines.push("**Prossimi passi suggeriti:**");
                    structured.nextActions.forEach((a, i) => lines.push(`${i + 1}. ${a}`));
                }
            } else {
                // content already is the formatted reply (summary + bullets from buildFormattedReply)
                lines.push(msg.content.trim());
            }
            lines.push("");
        }
    }

    return lines.join("\n");
}

/** What the kit's runtime does without and with its server, for the README (§9.7). */
export interface KitCapabilitySummary {
    /** Capture forms of this version: they need the server. */
    captureForms: string[];
    /** Mailto forms: they open the mail client, with or without the server. */
    mailtoForms: string[];
    /** The version uses the Arcade SDK: saves need the server. */
    arcade: boolean;
}

function generateReadme(options: {
    projectName: string;
    exportId: string;
    snapshotId: string;
    placeholders: AssetPlaceholder[];
    filesIncluded: string[];
    chatMessages?: Message[];
    data?: ExportDataSummary;
    kit: KitCapabilitySummary;
    withServer: boolean;
}): string {
    const date = new Date().toISOString().slice(0, 10);
    const assetTable =
        options.placeholders.length === 0
            ? "_Nessun placeholder rilevato._"
            : [
                "| File | Usato in | Dimensioni consigliate |",
                "|---|---|---|",
                ...options.placeholders.map(
                    (p) => `| ${p.path} | ${p.usedIn} | ${p.recommendedSize ?? "—"} |`
                ),
            ].join("\n");

    const chatSection =
        options.chatMessages && options.chatMessages.length > 0
            ? `\n${renderChatHistorySection(options.chatMessages)}\n`
            : "";

    const { kit, withServer } = options;
    const offlineIt = [
        ...kit.captureForms.map((id) => `- il modulo \`${id}\`: **serve il server** (aperto da disco o su un hosting statico l'invio è rifiutato con un avviso visibile e nessun dato viene inviato)`),
        ...kit.mailtoForms.map((id) => `- il modulo \`${id}\`: apre il programma di posta, con o senza server`),
        ...(kit.arcade ? ["- i salvataggi del gioco: **serve il server** (senza, il gioco funziona ma non salva)"] : []),
    ];
    const offlineEn = [
        ...kit.captureForms.map((id) => `- the \`${id}\` form: **needs the server** (opened from disk or on a static host, submitting is refused with a visible notice and nothing is sent)`),
        ...kit.mailtoForms.map((id) => `- the \`${id}\` form: opens the mail client, with or without the server`),
        ...(kit.arcade ? ["- the game's saves: **need the server** (without it the game plays but does not save)"] : []),
    ];
    const serverFiles = [
        ...(kit.captureForms.length > 0 ? [`\`${KIT_FORMS_FILE}\` (un invio per riga)`] : []),
        ...(kit.arcade ? [`\`${KIT_STATE_FILE}\` (i salvataggi, separati per browser)`] : []),
    ];
    const hasData = Boolean(options.data) || withServer;

    return `# ${options.projectName} — Export Andy Code Cat

**Data export / Export date:** ${date}
**Export ID:** ${options.exportId}
**Snapshot:** ${options.snapshotId}

## Cosa c'è nel pacchetto

- \`site/\` — il sito: è l'unica cartella da mettere online.
${hasData ? "- `data/` — i dati (moduli, salvataggi, contenuti): privati, **mai** dentro una cartella pubblica.\n" : ""}${withServer ? "- `server/` — un piccolo server facoltativo (Node 18 o successivo, nessuna dipendenza) che fa funzionare moduli e salvataggi fuori dalla piattaforma.\n" : ""}
## Aprirlo

Doppio clic su \`site/index.html\`: pagine, stile, animazioni e controlli funzionano.
${offlineIt.length > 0 ? `Senza server:\n\n${offlineIt.join("\n")}\n` : ""}
## Metterlo online così com'è

Carica su qualsiasi hosting statico **solo il contenuto di \`site/\`**. Non caricare mai \`data/\` né
\`server/\` in una cartella pubblica.
${withServer ? `
## Farlo funzionare con moduli e salvataggi

Serve Node 18 o successivo. Dalla cartella del pacchetto:

\`\`\`bash
node server/server.mjs --port 8080
\`\`\`

poi apri http://127.0.0.1:8080/. Il server salva in ${serverFiles.join(" e ")}, un documento
MongoDB Extended JSON per riga (importabile con \`mongoimport\`). Per esporlo su internet mettilo dietro
un reverse proxy con HTTPS e avvialo con \`--host 0.0.0.0\`; fai un backup regolare di \`data/\`.
` : ""}
## Asset da sostituire

${assetTable}
${options.data ? `
## Dati del progetto

La cartella \`data/\` contiene i dati raccolti dal sito, importabili in MongoDB: istruzioni in
\`data/README.md\`. Dichiarazione di responsabilità accettata (versione ${options.data.noticeVersion}) il
${options.data.acceptedAt.toISOString()}.
` : ""}${withServer ? `
## Responsabilità

Fuori dalla piattaforma sei anche il gestore del servizio: chi compila un modulo o salva una partita
affida i suoi dati a te e al server che fai girare. L'informativa privacy e le pagine legali del sito
descrivono la piattaforma: vanno riviste prima di pubblicare il sito con il server.
` : ""}
## English

**What is in the package:** \`site/\` is the website and the only folder to upload.${hasData ? " `data/` holds the data (forms, saves, content): private, never inside a public folder." : ""}${withServer ? " `server/` is an optional small server (Node 18 or later, no dependencies) that makes forms and saves work outside the platform." : ""}

**Open it:** double-click \`site/index.html\`.${offlineEn.length > 0 ? ` Without the server:\n\n${offlineEn.join("\n")}\n` : ""}

**Put it online as it is:** upload the content of \`site/\` only to any static host. Never upload
\`data/\` or \`server/\` to a public folder.
${withServer ? `
**Run it with forms and saves:** Node 18 or later; from the package folder run
\`node server/server.mjs --port 8080\` and open http://127.0.0.1:8080/. Submissions and saves are
stored in \`data/\`, one MongoDB Extended JSON document per line (importable with \`mongoimport\`). To
expose it on the internet put it behind a reverse proxy with HTTPS and start it with
\`--host 0.0.0.0\`; back up \`data/\`. Outside the platform you are also the operator of the service:
review the privacy notice and the legal pages before going public.
` : ""}${chatSection}
---

*Generato da [Andy Code Cat](https://andycodecat.io)*
`;
}

// ---------------------------------------------------------------------------
// ZIP builder — accepts string or Buffer entries
// ---------------------------------------------------------------------------
async function buildZip(
    zipPath: string,
    files: Record<string, string | Buffer>
): Promise<void> {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(zipPath);
        const archive = archiver("zip", { zlib: { level: 6 } });

        output.on("close", resolve);
        archive.on("error", reject);

        archive.pipe(output);

        for (const [filename, content] of Object.entries(files)) {
            if (Buffer.isBuffer(content)) {
                archive.append(content, { name: filename });
            } else {
                archive.append(content, { name: filename });
            }
        }

        archive.finalize();
    });
}

async function sha256OfFile(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash("sha256");
        const stream = fs.createReadStream(filePath);
        stream.on("data", (d) => hash.update(d));
        stream.on("end", () => resolve(hash.digest("hex")));
        stream.on("error", reject);
    });
}

// ---------------------------------------------------------------------------
// Use case
// ---------------------------------------------------------------------------
export class ExportLayer1Zip {
    constructor(
        private readonly exportRepository: ExportRepository,
        private readonly snapshotRepository: PreviewSnapshotRepository,
        private readonly storage: LocalFileStorage,
        private readonly conversationRepository?: ConversationRepository,
        private readonly dataExport?: ExportDataDependencies,
    ) { }

    async execute(input: {
        projectId: string;
        userId: string;
        projectName: string;
        snapshotId?: string;
        conversationId?: string;
        formSettings?: ProjectFormSettings;
        /** The visitor accessibility companion goes into site/ (resolved by the caller). */
        accessibilityCompanion?: boolean;
        /** Include data/: requires the accepted declaration version (checked by the contract). */
        includeData?: boolean;
        dataResponsibility?: { noticeVersion: string };
    }): Promise<ExportRecord & { downloadToken: string; downloadUrl: string }> {
        // Resolve snapshot. AL-025: export follows the same version semantics as publication —
        // an explicit snapshotId wins; absent that, the active version is resolved at PROJECT
        // scope (AL-016: activation deactivates every snapshot in the project, not just the ones
        // in one conversation), matching PublishProject. conversationId is used below only to
        // pull chat history for the README, never to resolve which snapshot is active.
        let snapshot;
        if (input.snapshotId) {
            snapshot = await this.snapshotRepository.findById(input.projectId, input.snapshotId);
        } else {
            snapshot = await this.snapshotRepository.getActiveForProject(input.projectId);
        }

        if (!snapshot) {
            throw Object.assign(
                new Error(
                    input.snapshotId
                        ? "Snapshot not found"
                        : "No active snapshot found for this project. Provide a snapshotId, or activate a version first."
                ),
                { statusCode: 404 }
            );
        }

        try {
            assertNoUnresolvedMediaPlaceholders(snapshot.artifacts, {
                operation: "export",
                projectId: input.projectId,
                userId: input.userId,
                snapshotId: snapshot.id,
            });
        } catch (error) {
            if (error instanceof UnresolvedMediaPlaceholderError) {
                SystemNotifier.instance.emit({
                    projectId: input.projectId,
                    userId: input.userId,
                    audience: "both",
                    domain: "export",
                    severity: "error",
                    title: "Export bloccato: media non risolti",
                    message: `Risolvi o rigenera i media prima di esportare. Placeholder: ${error.keys.join(", ")}.`,
                    sourceEventType: "export_blocked_unresolved_media",
                    metadata: {
                        snapshotId: snapshot.id,
                        unresolvedMediaKeys: error.keys,
                    },
                });
            }
            throw error;
        }

        // Fetch conversation messages for README history (best-effort, non-blocking)
        let chatMessages: Message[] | undefined;
        if (input.conversationId && this.conversationRepository) {
            try {
                const conv = await this.conversationRepository.findById(
                    input.conversationId,
                    input.projectId
                );
                if (conv) chatMessages = conv.messages;
            } catch {
                // Non-critical: README will be generated without chat history
            }
        }

        // Post-process artifacts. The ZIP is the export kit (EXPORT_AND_PUBLISH_SPEC §B1.7): the
        // same runtime bundle as a publish, with the `kit` transport — forms and saves go to the
        // kit's own server when it runs, and are refused with a visible notice when it does not.
        assertGeneratedJavaScriptSyntax(snapshot.artifacts.js);
        assertArtifactConformance(snapshot.artifacts, snapshot.serviceManifest);
        const exportedAt = new Date();
        const formRuntime = prepareArtifactServices({
            artifacts: snapshot.artifacts,
            serviceManifest: snapshot.serviceManifest,
            formSettings: input.formSettings,
            delivery: "external-files",
            transport: "kit",
            accessibilityCompanion: input.accessibilityCompanion,
            exportedAt: exportedAt.toISOString(),
        });
        const processed = postProcess(formRuntime.artifacts);

        const capabilities = formRuntime.runtimePlan?.capabilities ?? [];
        const formsCapability = capabilities.find((capability) => capability.id === "forms");
        const formsMode = formsCapability?.id === "forms" ? formsCapability.mode : null;
        const compiledForms: FormDefinitionV1[] = (snapshot.serviceManifest?.forms ?? [])
            .filter((form) => formRuntime.compiledFormIds.includes(form.id));
        const kit: KitCapabilitySummary = {
            captureForms: formsMode === "capture" ? compiledForms.map((form) => form.id) : [],
            mailtoForms: formsMode === "mailto" ? compiledForms.map((form) => form.id) : [],
            arcade: capabilities.some((capability) => capability.id === "arcade"),
        };
        const withServer = kit.captureForms.length > 0 || kit.arcade;

        const filesIncluded: string[] = ["site/index.html"];
        if (processed.css.trim()) filesIncluded.push("site/style.css");
        if (processed.js.trim()) filesIncluded.push("site/script.js");
        filesIncluded.push(...Object.keys(formRuntime.runtimeFiles).map((file) => `site/${file}`));
        filesIncluded.push(`site/${SITE_POLICY_EXPORT_FILE}`);
        if (formRuntime.compiledFormIds.length > 0) filesIncluded.push("serviceManifest.json");
        if (withServer) filesIncluded.push("server/server.mjs", "server/site.json");
        filesIncluded.push("preview-screenshot.jpg", "preview-screenshot.pdf", "README.md");

        // Project data (opt-in). The declaration is recorded before any data is read, so a dump
        // never exists without it. Refused, never silently dropped, when it cannot be honoured.
        let dataDump: ProjectDataDump | undefined;
        let dataSummary: ExportDataSummary | undefined;
        if (input.includeData) {
            if (!this.dataExport) {
                throw Object.assign(new Error("Export with project data is not wired in this composition"), { statusCode: 500, code: "EXPORT_DATA_NOT_AVAILABLE" });
            }
            if (!input.dataResponsibility) {
                throw Object.assign(new Error("Including the project data requires accepting the data responsibility declaration"), {
                    statusCode: 400, code: "EXPORT_DATA_RESPONSIBILITY_REQUIRED",
                });
            }
            const acceptedAt = exportedAt;
            const recorded = await this.dataExport.projects.recordDataExportResponsibility(input.projectId, input.userId, {
                noticeVersion: input.dataResponsibility.noticeVersion,
                acceptedAt,
            });
            if (!recorded) throw Object.assign(new Error("Project not found"), { statusCode: 404 });
            dataDump = await buildProjectDataDump(this.dataExport.registry, { ownerUserId: input.userId, projectId: input.projectId }, {
                exportedAt: acceptedAt,
                noticeVersion: input.dataResponsibility.noticeVersion,
            });
            dataSummary = {
                noticeVersion: input.dataResponsibility.noticeVersion,
                acceptedAt,
                capabilities: dataDump.entries.map(({ capability, exported, total, truncated }) => ({ capability, exported, total, truncated })),
            };
            filesIncluded.splice(filesIncluded.indexOf("README.md"), 0, ...Object.keys(dataDump.files));
        }
        // The kit's server writes its dump files as visitors use the site. Without the dump the
        // folder starts with empty files, so what is collected is where the README says it is.
        const emptyDataFiles: Record<string, string> = {};
        if (withServer) {
            if (kit.captureForms.length > 0 && dataDump?.files[KIT_FORMS_FILE] === undefined) emptyDataFiles[KIT_FORMS_FILE] = "";
            if (kit.arcade && dataDump?.files[KIT_STATE_FILE] === undefined) emptyDataFiles[KIT_STATE_FILE] = "";
            filesIncluded.splice(filesIncluded.indexOf("README.md"), 0, ...Object.keys(emptyDataFiles));
        }

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h

        // Create pending record
        const record = await this.exportRepository.create({
            projectId: input.projectId,
            userId: input.userId,
            sourceType: "layer1_snapshot",
            snapshotId: snapshot.id,
            filesIncluded,
            assetPlaceholders: processed.placeholders,
            expiresAt,
        });

        try {
            const readme = generateReadme({
                projectName: input.projectName,
                exportId: record.id,
                snapshotId: snapshot.id,
                placeholders: processed.placeholders,
                filesIncluded,
                chatMessages,
                data: dataSummary,
                kit,
                withServer,
            });

            // Build ZIP in memory-mapped temp path
            const zipDir = path.dirname(this.storage.exportZipPath(input.userId, input.projectId, record.id));
            await this.storage.ensureDir(zipDir);
            const zipPath = this.storage.exportZipPath(input.userId, input.projectId, record.id);

            // Capture JPG and PDF screenshots in parallel
            const captureRuntime = prepareArtifactServices({
                artifacts: snapshot.artifacts,
                serviceManifest: snapshot.serviceManifest,
                formSettings: input.formSettings,
                delivery: "inline-preview",
            });
            const captureHtmlDoc = buildFullDoc(
                captureRuntime.artifacts.html,
                captureRuntime.artifacts.css,
                captureRuntime.artifacts.js,
            );
            const [captureJpg, capturePdf] = await Promise.all([
                // A failed capture leaves the preview out of the ZIP; the reason is logged (B4b review N4).
                captureHtml(captureHtmlDoc, "jpg").catch((error: unknown) => { console.warn("[export] preview.jpg capture failed:", error instanceof Error ? error.message : error); return null; }),
                captureHtml(captureHtmlDoc, "pdf").catch((error: unknown) => { console.warn("[export] preview.pdf capture failed:", error instanceof Error ? error.message : error); return null; }),
            ]);

            const files: Record<string, string | Buffer> = {
                "site/index.html": processed.html,
                "site/style.css": processed.css,
                "site/script.js": processed.js,
                "README.md": readme,
                // The site's policy, where its data-andy-legal links point in the ZIP (siteLegal.ts).
                [`site/${SITE_POLICY_EXPORT_FILE}`]: renderSiteLegalPage(siteLegalFactsOf({
                    siteName: input.projectName,
                    updatedAt: new Date(),
                    artifacts: snapshot.artifacts,
                    serviceManifest: snapshot.serviceManifest,
                    formSettings: input.formSettings,
                    retentionDays: null,
                })),
                ...Object.fromEntries(Object.entries(formRuntime.runtimeFiles).map(([file, source]) => [`site/${file}`, source])),
                ...(dataDump?.files ?? {}),
                ...emptyDataFiles,
            };
            if (withServer) {
                files["server/server.mjs"] = buildKitServerSource();
                files["server/site.json"] = JSON.stringify(buildKitSiteConfig({
                    exportedAt,
                    forms: kit.captureForms.length > 0 ? compiledForms : [],
                    privacyNoticeVersion: input.formSettings?.mode === "capture" ? input.formSettings.privacyNotice?.version : undefined,
                    state: kit.arcade,
                }), null, 2);
            }
            if (formRuntime.compiledFormIds.length > 0 && snapshot.serviceManifest) {
                files["serviceManifest.json"] = JSON.stringify(snapshot.serviceManifest, null, 2);
            }
            if (captureJpg) files["preview-screenshot.jpg"] = captureJpg;
            if (capturePdf) files["preview-screenshot.pdf"] = capturePdf;

            await buildZip(zipPath, files);

            const fileSize = await this.storage.fileSize(zipPath);
            const fileSha256 = await sha256OfFile(zipPath);

            if (dataSummary && this.dataExport?.register) {
                await this.dataExport.register.record({
                    ownerUserId: input.userId,
                    projectId: input.projectId,
                    userId: input.userId,
                    capability: "zip",
                    filter: {},
                    format: "zip",
                    rows: dataSummary.capabilities.reduce((sum, entry) => sum + entry.exported, 0),
                    sha256: fileSha256,
                    at: exportedAt,
                });
            }

            const updated = await this.exportRepository.updateReady(record.id, { fileSize, fileSha256, ...(dataSummary ? { data: dataSummary } : {}) });

            const ttl = env.EXPORT_DOWNLOAD_TTL;
            const downloadToken = jwt.sign(
                { sub: record.id, userId: input.userId, projectId: input.projectId },
                env.EXPORT_JWT_SECRET,
                { expiresIn: ttl as jwt.SignOptions["expiresIn"] }
            );

            const downloadUrl = `/v1/download/${downloadToken}`;

            return {
                ...(updated ?? record),
                filesIncluded,
                assetPlaceholders: processed.placeholders,
                downloadToken,
                downloadUrl,
            };
        } catch (err) {
            await this.exportRepository.updateFailed(record.id, String((err as Error).message));
            throw err;
        }
    }
}
