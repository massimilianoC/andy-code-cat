/**
 * Test harness for the export kit's standalone server: writes a kit directory (site/, server/),
 * runs the generated `server/server.mjs` with the real `node` on an ephemeral port, and talks to
 * it over plain HTTP (node:http, so Origin and Cookie headers are sent exactly as given).
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { FormDefinitionV1 } from "@andy-code-cat/contracts";
import { buildKitServerSource, buildKitSiteConfig } from "../kitServer";

export const CONTACT_FORM: FormDefinitionV1 = {
    id: "contact",
    kind: "contact",
    title: "Contatti",
    purposeKey: "contact-request",
    submitLabel: "Invia",
    successMessage: "Grazie",
    privacyNoticeRef: "project-default",
    steps: [{
        id: "one",
        title: "Uno",
        fields: [
            { id: "name", type: "text", label: "Nome", required: true, maxLength: 20, minLength: 2, dataCategory: "identity" },
            { id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" },
            { id: "message", type: "textarea", label: "Messaggio", required: false, dataCategory: "request" },
            { id: "topic", type: "select", label: "Tema", required: false, options: [{ value: "sales", label: "Vendite" }, { value: "support", label: "Supporto" }], dataCategory: "request" },
            { id: "privacy", type: "checkbox", label: "Accetto", required: true, dataCategory: "consent" },
        ],
    }, {
        id: "two",
        title: "Due",
        fields: [
            { id: "people", type: "number", label: "Persone", required: false, min: 1, max: 10, dataCategory: "request" },
            { id: "day", type: "date", label: "Giorno", required: false, dataCategory: "request" },
            { id: "site", type: "url", label: "Sito", required: false, dataCategory: "contact" },
            { id: "phone", type: "tel", label: "Telefono", required: false, dataCategory: "contact" },
            { id: "at", type: "time", label: "Ora", required: false, dataCategory: "request" },
        ],
    }],
};

export interface RunningKit {
    dir: string;
    base: string;
    port: number;
    output: string[];
    stop(): Promise<void>;
}

/** A kit directory with the generated server and a minimal site; `files` adds or overrides files. */
export function writeKit(options: { forms?: FormDefinitionV1[]; state?: boolean; files?: Record<string, string>; dir?: string } = {}): string {
    const dir = options.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), "andy-kit-"));
    const files: Record<string, string> = {
        "site/index.html": "<!doctype html><html><head><title>Kit</title></head><body>kit home</body></html>",
        "server/server.mjs": buildKitServerSource(),
        "server/site.json": JSON.stringify(buildKitSiteConfig({
            exportedAt: new Date("2026-11-30T12:00:00.000Z"),
            forms: options.forms ?? [CONTACT_FORM],
            privacyNoticeVersion: "notice-1",
            state: options.state ?? true,
        })),
        "data/secret.json": "{\"private\":true}\n",
        ...(options.files ?? {}),
    };
    for (const [name, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), content);
    }
    return dir;
}

/** Runs `node server/server.mjs --port 0` in `dir` and resolves once it listens. */
export function runKit(dir: string): Promise<RunningKit> {
    const child: ChildProcess = spawn(process.execPath, [path.join(dir, "server", "server.mjs"), "--port", "0"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    const output: string[] = [];
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`kit server did not start: ${output.join("")}`)), 10_000);
        const onData = (chunk: Buffer) => {
            output.push(chunk.toString());
            const match = /at http:\/\/127\.0\.0\.1:(\d+)\//.exec(output.join(""));
            if (!match) return;
            clearTimeout(timer);
            const port = Number(match[1]);
            resolve({
                dir,
                base: `http://127.0.0.1:${port}`,
                port,
                output,
                stop: () => new Promise((done) => {
                    if (child.exitCode !== null || child.signalCode !== null) { done(); return; }
                    child.once("exit", () => done());
                    child.kill("SIGTERM");
                }),
            });
        };
        child.stdout!.on("data", onData);
        child.stderr!.on("data", (chunk: Buffer) => output.push(chunk.toString()));
        child.once("exit", (code) => { clearTimeout(timer); if (code !== null && code !== 0) reject(new Error(`kit server exited ${code}: ${output.join("")}`)); });
    });
}

export interface KitResponse {
    status: number;
    headers: http.IncomingHttpHeaders;
    text: string;
    json: any;
}

export function request(kit: RunningKit, method: string, pathname: string, options: { body?: unknown; raw?: string; headers?: Record<string, string> } = {}): Promise<KitResponse> {
    return new Promise((resolve, reject) => {
        const payload = options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
        const req = http.request({
            host: "127.0.0.1",
            port: kit.port,
            method,
            path: pathname,
            headers: {
                ...(payload !== undefined ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload)) } : {}),
                ...(options.headers ?? {}),
            },
        }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk: Buffer) => chunks.push(chunk));
            res.on("end", () => {
                const text = Buffer.concat(chunks).toString("utf8");
                let json: unknown = null;
                try { json = JSON.parse(text); } catch { json = null; }
                resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
            });
        });
        req.on("error", reject);
        if (payload !== undefined) req.write(payload);
        req.end();
    });
}

/** Lines of a dump file, parsed. */
export function dumpLines(dir: string, file: string): any[] {
    const full = path.join(dir, file);
    if (!fs.existsSync(full)) return [];
    return fs.readFileSync(full, "utf8").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
}
