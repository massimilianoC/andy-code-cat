/**
 * Try the web-reference module on real sites from the terminal (docs/specs/WEB_REFERENCE_MODULE.md §8).
 *
 *   npm run web-reference:try -w apps/api -- https://example.com [url…]   (at most 4)
 *
 * Runs on the host, with the production composition (public-web guard, static reading, browser
 * capture when a Chrome/Chromium is found and the process is not root). Prints a readable summary of
 * what was extracted and then, separately, the exact STYLE REFERENCE block the model would receive
 * (the same resolver the brief and the generation use, over the reading as it would be stored).
 * Nothing is written: no database, no files.
 */
import fs from "node:fs";
import type { ProjectAsset } from "../domain/entities/ProjectAsset";
import type { WebReferenceResult } from "../domain/webReference/WebReference";
import { buildWebReferenceContext } from "../application/webReference/ResolveWebReferenceContext";
import { composeReadWebReference } from "../composition/composeReadWebReference";

function line(label: string, value: string | null | undefined): string {
    return `  ${label.padEnd(12)} ${value && value.length ? value : "–"}`;
}

export function describeResult(result: WebReferenceResult): string {
    const out: string[] = [];
    out.push(`${result.url}`);
    out.push(line("status", `${result.status}${result.reason ? ` — ${result.reason}` : ""}`));
    const staticStyles = result.trace.staticStyles;
    if (staticStyles) {
        out.push(line("static CSS", `${staticStyles.stylesheets.length} sheet(s) read, ${staticStyles.skipped.length} skipped, `
            + `${staticStyles.inlineStyleBytes} B inline, ${staticStyles.styleAttributes} style attributes; usable: ${staticStyles.usable ? "yes" : "no"}`));
        for (const sheet of staticStyles.stylesheets) out.push(line("", `read    ${sheet.url} (${sheet.bytes} B)`));
        for (const sheet of staticStyles.skipped) out.push(line("", `skipped ${sheet.url}: ${sheet.reason}`));
        if (staticStyles.frameworkHints.length || staticStyles.javascriptShell) {
            out.push(line("framework", `${staticStyles.frameworkHints.join(", ") || "unknown"}${staticStyles.javascriptShell ? " (empty JavaScript shell)" : ""}`));
        }
    }
    out.push(line("capture", result.trace.capture ? `ok, ${result.trace.capture.durationMs} ms` : result.trace.captureError ?? "not run"));
    const tokens = result.tokens;
    if (!tokens) return out.join("\n");
    out.push(line("source", tokens.source === "static" ? "static (declared CSS, approximate)" : "rendered (measured on the page)"));
    out.push(line("theme", tokens.theme));
    const p = tokens.palette;
    out.push(line("palette", [`bg ${p.background ?? "–"}`, `surface ${p.surface ?? "–"}`, `text ${p.text ?? "–"}`, `accents ${p.accents.join(" ") || "–"}`].join(" · ")));
    out.push(line("ranked", p.ranked.map((c) => `${c.hex} ${Math.round(c.share * 100)}%`).join(", ")));
    const t = tokens.typography;
    out.push(line("headings", t.heading ? `${t.heading.family} (${t.heading.generic}) ${t.heading.weight}` : null));
    out.push(line("body", t.body ? `${t.body.family} (${t.body.generic}) ${t.body.sizePx}px${t.body.lineHeight ? `/${t.body.lineHeight}` : ""}` : null));
    out.push(line("scale", `h1 ${t.scale.h1 ?? "–"} · h2 ${t.scale.h2 ?? "–"} · h3 ${t.scale.h3 ?? "–"} · body ${t.scale.body ?? "–"} px; ${t.pairing}`));
    out.push(line("web fonts", t.webFonts.join(", ")));
    out.push(line("shape", `corners ${tokens.shape.corners} (${tokens.shape.radiusPx.join("/") || "–"} px), buttons ${tokens.shape.buttonRadiusPx ?? "–"} px, elevation ${tokens.shape.elevation}`));
    out.push(line("spacing", `density ${tokens.spacing.density}, section padding ${tokens.spacing.sectionPaddingPx ?? "–"} px, gaps ${tokens.spacing.gapsPx.join("/") || "–"} px`));
    out.push(line("variables", tokens.cssVariables.map((v) => `${v.name}: ${v.value}`).join("; ")));
    if (result.meta) out.push(line("title", result.meta.title));
    return out.join("\n");
}

/** A system Chrome/Chromium, for a host where puppeteer's own download is missing or broken. */
const SYSTEM_BROWSERS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
];

async function main(): Promise<void> {
    const urls = process.argv.slice(2).filter((arg) => !arg.startsWith("-"));
    if (urls.length === 0 || urls.length > 4) {
        console.error("usage: npm run web-reference:try -w apps/api -- <url> [url…]   (1 to 4 URLs)");
        process.exit(2);
    }
    if (!process.env.PUPPETEER_EXECUTABLE_PATH) {
        const found = SYSTEM_BROWSERS.find((path) => fs.existsSync(path));
        if (found) process.env.PUPPETEER_EXECUTABLE_PATH = found;
    }
    console.error(`browser: ${process.env.PUPPETEER_EXECUTABLE_PATH ?? "puppeteer's own download"}`);
    const reader = composeReadWebReference();
    const results = await reader.execute({
        urls,
        onProgress: (result) => console.error(`… ${result.url}: ${result.status}`),
    });

    console.log("\n=== What was extracted ===\n");
    console.log(results.map(describeResult).join("\n\n"));

    // The block exactly as the brief and the generation receive it: the stored reading, rendered once.
    const now = new Date();
    const assets = results.map((result, index): ProjectAsset => {
        const { screenshots: _screenshots, ...stored } = result;
        return {
            id: `try-${index}`, projectId: "try", userId: "try", scope: "project", originalName: result.host ?? result.url,
            storedFilename: "", mimeType: "text/uri-list", fileSize: 0, source: "url_reference", externalUrl: result.url,
            createdAt: new Date(now.getTime() + index),
            webReference: { status: result.status, reason: result.reason, readAt: now, fetched: true, result: stored, screenshots: {} },
        };
    });
    console.log("\n=== STYLE REFERENCE block sent to the model ===\n");
    console.log(buildWebReferenceContext(assets, "try").block);
}

main().then(() => process.exit(0), (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
