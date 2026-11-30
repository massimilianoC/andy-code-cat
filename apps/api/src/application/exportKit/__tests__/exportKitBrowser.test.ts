/**
 * The export kit end to end (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §9.8, kit step 1): a ZIP built by
 * the real export use case from a capture-form site and from an Arcade game, extracted, opened in a
 * real Chrome three ways — from disk, from a static host, through its own `server/server.mjs`.
 *
 * Needs a Chrome or Chromium binary: PUPPETEER_EXECUTABLE_PATH, or a system install at a standard
 * path. Without one the browser part is reported as skipped, with the reason, never as passed.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import AdmZip from "adm-zip";
import puppeteer, { type Browser, type Page } from "puppeteer";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FormDefinitionV1, ServiceManifestV1 } from "@andy-code-cat/contracts";
import type { PreviewSnapshot } from "../../../domain/entities/PreviewSnapshot";
import type { ProjectFormSettings } from "../../../domain/entities/Project";
import { prepareArtifactServices } from "../../platform-runtime/prepareArtifactServices";
import { KIT_FORMS_FILE, KIT_STATE_FILE } from "../kitServer";
import { dumpLines, runKit, type RunningKit } from "./kitHarness";

vi.mock("../../../infra/capture/PuppeteerCaptureService", async (original) => ({
    ...(await original<typeof import("../../../infra/capture/PuppeteerCaptureService")>()),
    captureHtml: vi.fn(async () => null),
}));

const CHROME = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].find((candidate): candidate is string => Boolean(candidate) && fs.existsSync(candidate!));
if (!CHROME) console.warn("[exportKitBrowser] SKIPPED browser part: no Chrome/Chromium binary (set PUPPETEER_EXECUTABLE_PATH)");

const FORM: FormDefinitionV1 = {
    id: "contact",
    kind: "contact",
    title: "Contatti",
    purposeKey: "contact-request",
    submitLabel: "Invia",
    successMessage: "Grazie!",
    privacyNoticeRef: "project-default",
    steps: [{
        id: "one",
        title: "Uno",
        fields: [
            { id: "name", type: "text", label: "Nome", required: true, dataCategory: "identity" },
            { id: "email", type: "email", label: "Email", required: true, dataCategory: "contact" },
        ],
    }],
};
const MANIFEST: ServiceManifestV1 = { version: "service-manifest-v1", forms: [FORM] };
const CAPTURE: ProjectFormSettings = {
    enabled: true,
    mode: "capture",
    privacyNotice: { version: "notice-2026", url: "https://example.com/privacy", controllerName: "Example", contactEmail: "privacy@example.com" },
};
const SITE: PreviewSnapshot = {
    id: "snap-site",
    projectId: "project-1",
    conversationId: "c-1",
    isActive: true,
    artifacts: {
        html: "<!doctype html><html lang=\"it\"><head><title>Sito</title></head><body><main><h1>Forno</h1><div data-andy-form=\"contact\"></div></main></body></html>",
        css: "main{font-family:sans-serif}",
        js: "",
    },
    serviceManifest: MANIFEST,
    createdAt: new Date("2026-11-30T00:00:00.000Z"),
};
const GAME: PreviewSnapshot = {
    id: "snap-game",
    projectId: "project-2",
    conversationId: "c-2",
    isActive: true,
    artifacts: {
        html: "<!doctype html><html lang=\"it\"><head><title>Gioco</title></head><body><canvas id=\"c\" width=\"320\" height=\"240\"></canvas></body></html>",
        css: "",
        js: [
            "window.outcome = [];",
            "AndyArcade.load('slot-1')",
            "  .then(function (value) { window.outcome.push('load:' + JSON.stringify(value)); return AndyArcade.save('slot-1', { level: (value ? value.level : 0) + 1 }); })",
            "  .then(function (ok) { window.outcome.push('save:' + ok); })",
            "  .catch(function (error) { window.outcome.push('error:' + error.code); })",
            "  .then(function () { window.finished = true; });",
        ].join("\n"),
    },
    createdAt: new Date("2026-11-30T00:00:00.000Z"),
};

let root: string;

beforeAll(() => {
    process.env.MONGODB_URI = "mongodb://localhost:27017/test";
    process.env.JWT_ACCESS_SECRET = "test-access-secret";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
    process.env.EXPORT_JWT_SECRET = "test-export-secret";
    root = fs.mkdtempSync(path.join(os.tmpdir(), "andy-kit-zip-"));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Runs the real export use case and extracts the ZIP; returns the folder and the entry names. */
async function exportKit(snapshot: PreviewSnapshot, formSettings?: ProjectFormSettings): Promise<{ dir: string; names: string[]; filesIncluded: string[] }> {
    const { ExportLayer1Zip } = await import("../../use-cases/ExportLayer1Zip");
    const { LocalFileStorage } = await import("../../../infra/storage/LocalFileStorage");
    const storage = Object.create(LocalFileStorage.prototype) as InstanceType<typeof LocalFileStorage>;
    storage.exportZipPath = (_user: string, _project: string, id: string) => path.join(root, `${id}.zip`);
    const exportRepo = {
        create: vi.fn(async (input: Record<string, unknown>) => ({ ...input, id: `export-${Math.random().toString(16).slice(2)}`, status: "pending", downloadCount: 0, createdAt: new Date() })),
        updateReady: vi.fn(async () => null),
        updateFailed: vi.fn(),
    };
    const useCase = new ExportLayer1Zip(exportRepo as any, { findById: vi.fn(async () => snapshot), getActiveForProject: vi.fn(async () => snapshot) } as any, storage);
    const result = await useCase.execute({ projectId: snapshot.projectId, userId: "user-1", projectName: "Demo", formSettings });
    const zip = new AdmZip(path.join(root, `${result.id}.zip`));
    const dir = path.join(root, result.id);
    zip.extractAllTo(dir, true);
    return { dir, names: zip.getEntries().map((entry) => entry.entryName).sort(), filesIncluded: result.filesIncluded };
}

describe("export kit — ZIP layout", () => {
    it("puts the site in site/, the server in server/, the data files in data/ — and nothing private in site/", async () => {
        const { dir, names, filesIncluded } = await exportKit(SITE, CAPTURE);
        const bundle = names.find((name) => /^site\/pf-runtime\.[a-f0-9]{12}\.js$/.test(name));
        expect(bundle).toBeDefined();
        expect(names).toEqual(expect.arrayContaining(["README.md", "site/index.html", "site/style.css", "server/server.mjs", "server/site.json", KIT_FORMS_FILE]));
        expect(names.filter((name) => !/^(site|data|server)\//.test(name)).sort()).toEqual(["README.md", "serviceManifest.json"]);
        expect(filesIncluded).toEqual(expect.arrayContaining(["site/index.html", bundle, "server/server.mjs", KIT_FORMS_FILE]));
        expect(fs.readFileSync(path.join(dir, KIT_FORMS_FILE), "utf8")).toBe("");

        const siteJson = JSON.parse(fs.readFileSync(path.join(dir, "server/site.json"), "utf8"));
        expect(siteJson).toMatchObject({ andyKit: 1, forms: [{ id: "contact" }], privacyNoticeVersion: "notice-2026", state: false });
        const readme = fs.readFileSync(path.join(dir, "README.md"), "utf8");
        expect(readme).toContain("node server/server.mjs");
        expect(readme).toContain("il modulo `contact`: **serve il server**");
        expect(readme).toContain("Run it with forms and saves");
    });

    it("ships the bundle of a publish byte for byte; only the config names the kit transport", async () => {
        const { dir, names } = await exportKit(SITE, CAPTURE);
        const published = prepareArtifactServices({ artifacts: SITE.artifacts, serviceManifest: MANIFEST, formSettings: CAPTURE, delivery: "external-files", publishId: "ab12cd34" });
        const [file, source] = Object.entries(published.runtimeFiles)[0]!;
        expect(names).toContain(`site/${file}`);
        expect(fs.readFileSync(path.join(dir, "site", file), "utf8")).toBe(source);
        const html = fs.readFileSync(path.join(dir, "site/index.html"), "utf8");
        expect(html).toContain("&quot;transport&quot;:&quot;kit&quot;");
        expect(html).not.toContain("/p/ab12cd34/");
    });

    it("adds no server to a version that needs none", async () => {
        const plain: PreviewSnapshot = { ...SITE, serviceManifest: undefined, artifacts: { ...SITE.artifacts, html: "<!doctype html><html><head><title>x</title></head><body>Hi</body></html>" } };
        const { names } = await exportKit(plain);
        expect(names.filter((name) => name.startsWith("server/") || name.startsWith("data/"))).toEqual([]);
        expect(names).toContain("site/index.html");
    });
});

describe.skipIf(!CHROME)("export kit — in a browser", () => {
    let browser: Browser;
    const servers: RunningKit[] = [];

    beforeAll(async () => {
        browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--allow-file-access-from-files"] });
    }, 30_000);
    afterAll(async () => {
        await browser?.close();
        for (const server of servers) await server.stop();
    });

    async function open(url: string, context?: Awaited<ReturnType<Browser["createBrowserContext"]>>): Promise<{ page: Page; requests: string[]; errors: string[] }> {
        const page = await (context ?? browser).newPage();
        const requests: string[] = [];
        const errors: string[] = [];
        page.on("request", (request) => { if (!request.url().startsWith("file:")) requests.push(`${request.method()} ${request.url()}`); });
        page.on("pageerror", (error) => errors.push(String(error)));
        await page.goto(url, { waitUntil: "load" });
        return { page, requests, errors };
    }

    /** A static host for site/ only: no kit server behind it. */
    async function staticHost(dir: string): Promise<{ base: string; close(): void }> {
        const server = http.createServer((req, res) => {
            const name = (req.url ?? "/").split("?")[0] === "/" ? "index.html" : decodeURIComponent((req.url ?? "/").slice(1).split("?")[0]!);
            const file = path.join(dir, "site", name);
            if (!file.startsWith(path.join(dir, "site")) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
            res.writeHead(200, { "Content-Type": name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : "text/html" });
            res.end(fs.readFileSync(file));
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
    }

    it("form from disk: refused up front with its notice, and no request is ever made", async () => {
        const { dir } = await exportKit(SITE, CAPTURE);
        const { page, requests, errors } = await open(`file://${path.join(dir, "site/index.html")}`);
        await page.waitForFunction(() => document.querySelector("form")?.getAttribute("data-pf-state") === "unavailable", { timeout: 10_000 });
        expect(await page.$eval(".pf-form__status", (node) => node.textContent)).toContain("con il server incluso");
        await page.type("input[name='name']", "Ada");
        await page.type("input[name='email']", "ada@example.com");
        await page.click("button[type='submit']");
        await page.waitForFunction(() => document.querySelector("form")?.getAttribute("data-pf-state") === "unavailable");
        expect(await page.evaluate(() => {
            const andy = (window as unknown as { Andy: { capabilities: { transport: string; server: boolean | null; exportedAt: string | null } } }).Andy;
            return { transport: andy.capabilities.transport, server: andy.capabilities.server, exported: typeof andy.capabilities.exportedAt };
        })).toEqual({ transport: "kit", server: false, exported: "string" });
        expect(requests).toEqual([]);
        expect(errors).toEqual([]);
        await page.close();
    });

    it("form on a static host: one health probe, then refused with its notice", async () => {
        const { dir } = await exportKit(SITE, CAPTURE);
        const host = await staticHost(dir);
        try {
            const { page, requests } = await open(`${host.base}/`);
            await page.waitForFunction(() => document.querySelector("form")?.getAttribute("data-pf-state") === "unavailable", { timeout: 10_000 });
            expect(requests.filter((entry) => entry.includes("/_pf/"))).toEqual([`GET ${host.base}/_pf/health`]);
            await page.close();
        } finally {
            host.close();
        }
    });

    it("form with the kit server: the submission is stored as one line of data/forms.json", async () => {
        const { dir } = await exportKit(SITE, CAPTURE);
        const kit = await runKit(dir);
        servers.push(kit);
        const { page, errors } = await open(`${kit.base}/`);
        await page.waitForSelector("form[data-pf-mounted='true']", { timeout: 10_000 });
        await page.waitForFunction(() => (window as unknown as { Andy: { capabilities: { server: boolean | null } } }).Andy.capabilities.server === true);
        expect(await page.evaluate(() => document.querySelector("form")?.getAttribute("data-pf-state"))).not.toBe("unavailable");
        await page.type("input[name='name']", "Ada");
        await page.type("input[name='email']", "ada@example.com");
        const consent = await page.$("input[type='checkbox'][required]");
        if (consent) await consent.click();
        await page.click("button[type='submit']");
        await page.waitForFunction(() => document.querySelector("form")?.getAttribute("data-pf-state") === "success", { timeout: 10_000 });
        const lines = dumpLines(dir, KIT_FORMS_FILE);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatchObject({ groupId: "contact", data: { fields: { name: "Ada", email: "ada@example.com" }, source: "export-kit", privacyNoticeVersion: "notice-2026" } });
        expect(errors).toEqual([]);
        await page.close();
    });

    it("game from disk: plays, and its saves reject STATE_UNAVAILABLE without a request", async () => {
        const { dir, names } = await exportKit(GAME);
        expect(names).toEqual(expect.arrayContaining(["server/server.mjs", KIT_STATE_FILE]));
        const { page, requests, errors } = await open(`file://${path.join(dir, "site/index.html")}`);
        await page.waitForFunction(() => (window as unknown as { finished?: boolean }).finished === true, { timeout: 10_000 });
        expect(await page.evaluate(() => (window as unknown as { outcome: string[] }).outcome)).toEqual(["error:STATE_UNAVAILABLE"]);
        expect(requests).toEqual([]);
        expect(errors).toEqual([]);
        await page.close();
    });

    it("game with the kit server: a save survives a reload, and another browser does not see it", async () => {
        const { dir } = await exportKit(GAME);
        const kit = await runKit(dir);
        servers.push(kit);
        const first = await open(`${kit.base}/`);
        await first.page.waitForFunction(() => (window as unknown as { finished?: boolean }).finished === true, { timeout: 10_000 });
        expect(await first.page.evaluate(() => (window as unknown as { outcome: string[] }).outcome)).toEqual(["load:null", "save:true"]);
        await first.page.reload({ waitUntil: "load" });
        await first.page.waitForFunction(() => (window as unknown as { finished?: boolean }).finished === true, { timeout: 10_000 });
        expect(await first.page.evaluate(() => (window as unknown as { outcome: string[] }).outcome)).toEqual(["load:{\"level\":1}", "save:true"]);
        expect(first.errors).toEqual([]);
        await first.page.close();

        const other = await browser.createBrowserContext();
        const second = await open(`${kit.base}/`, other);
        await second.page.waitForFunction(() => (window as unknown as { finished?: boolean }).finished === true, { timeout: 10_000 });
        expect(await second.page.evaluate(() => (window as unknown as { outcome: string[] }).outcome)).toEqual(["load:null", "save:true"]);
        await other.close();

        const lines = dumpLines(dir, KIT_STATE_FILE);
        expect(lines).toHaveLength(2);
        expect(lines.map((line) => line.data.value).sort((a, b) => a.level - b.level)).toEqual([{ level: 1 }, { level: 2 }]);
    }, 30_000);
});
