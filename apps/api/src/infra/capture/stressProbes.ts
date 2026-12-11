/**
 * The five dynamic probes of the stress batch (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30 §6),
 * run in headless Chromium on the version as the preview delivers it (bundle inline). Static facts
 * are the scanner's job; these only check what has to run to be known.
 */
import type { Browser, Page } from "puppeteer";
import type { ProbeOutcome, StressProbe } from "../../application/stress/stressBatch";
import { GuardPins, proxiedBrowserArgs, startGuardedEgressProxy, type EgressProxy } from "../webReference/guardedEgressProxy";
import { launchCaptureBrowser } from "./captureBrowser";
import { defaultCaptureGuard, screenCaptureRequest } from "./captureNetwork";

export interface ProbeInput {
    /** The full document as delivered (runtime inline, css and js inline). */
    html: string;
    formFields: Array<{ formId: string; fieldIds: string[] }>;
    pages: number;
    lists: number;
    game: boolean;
}

export interface ProbeRun {
    probes: Record<StressProbe, ProbeOutcome>;
    notes: string[];
}

/** Inline style.css and script.js so the document runs from about:blank, as srcdoc does. */
export function inlineDelivery(html: string, css: string, js: string): string {
    let doc = html
        .replace(/<link\b[^>]*href=(['"])(?:\.\/)?style\.css\1[^>]*>/gi, "")
        .replace(/<script\b[^>]*src=(['"])(?:\.\/)?script\.js\1[^>]*>\s*<\/script>/gi, "");
    const style = css.trim() ? `<style>${css}</style>` : "";
    const script = js.trim() ? `<script>${js.replace(/<\/script/gi, "<\\/script")}</script>` : "";
    doc = /<\/head>/i.test(doc) ? doc.replace(/<\/head>/i, `${style}</head>`) : `${style}${doc}`;
    doc = /<\/body>/i.test(doc) ? doc.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${script}</body>`) : `${doc}${script}`;
    return doc;
}

/** One browser for a whole batch: its proxy counts bytes across every page, so no per-capture cap here. */
const BATCH_TRANSFER_BYTES = Number.MAX_SAFE_INTEGER;

/** The same launch and network boundary as page capture (captureBrowser.ts, captureNetwork.ts). */
export class StressProber {
    private browser: Browser | null = null;
    private proxy: EgressProxy | null = null;
    private pins: GuardPins | null = null;

    async open(): Promise<void> {
        this.pins = new GuardPins(await defaultCaptureGuard());
        this.proxy = await startGuardedEgressProxy({ pins: this.pins, maxTransferBytes: BATCH_TRANSFER_BYTES });
        this.browser = (await launchCaptureBrowser([
            ...proxiedBrowserArgs(this.proxy.url),
            "--autoplay-policy=no-user-gesture-required",
        ])).browser;
    }

    async close(): Promise<void> {
        await this.browser?.close().catch(() => undefined);
        this.browser = null;
        await this.proxy?.close();
        this.proxy = null;
    }

    async run(input: ProbeInput): Promise<ProbeRun> {
        if (!this.browser) throw new Error("StressProber.open() first");
        const notes: string[] = [];
        const probes: Record<StressProbe, ProbeOutcome> = {
            BOOT_CLEAN: "fail",
            FORM_COMPILED: input.formFields.length > 0 ? "fail" : "n/a",
            PAGES_SWITCH: input.pages > 0 ? "fail" : "n/a",
            LIST_RENDERS: input.lists > 0 ? "fail" : "n/a",
            GAME_RUNS: input.game ? "fail" : "n/a",
        };
        const page = await this.browser.newPage();
        try {
            const pins = this.pins!;
            await page.setRequestInterception(true);
            page.on("request", (request) => { void screenCaptureRequest(request, pins); });
            await page.setViewport({ width: 1280, height: 800 });
            const errors: string[] = [];
            page.on("pageerror", (error) => errors.push(error instanceof Error ? error.message : String(error)));
            await page.evaluateOnNewDocument(() => {
                const w = window as unknown as { __probe: { refused: number; frames: number } };
                w.__probe = { refused: 0, frames: 0 };
                window.addEventListener("andy:refused", () => { w.__probe.refused++; });
                const raf = window.requestAnimationFrame.bind(window);
                window.requestAnimationFrame = (callback) => raf((time) => { w.__probe.frames++; callback(time); });
            });
            await page.setContent(input.html, { waitUntil: "load", timeout: 30_000 });
            await sleep(3_000);
            const refused = await page.evaluate(() => (window as unknown as { __probe: { refused: number } }).__probe.refused);
            probes.BOOT_CLEAN = errors.length === 0 && refused === 0 ? "pass" : "fail";
            if (errors.length) notes.push(`BOOT_CLEAN: ${errors[0]!.slice(0, 160)}`);
            if (refused) notes.push(`BOOT_CLEAN: ${refused} andy:refused`);

            if (input.formFields.length > 0) probes.FORM_COMPILED = await formsCompiled(page, input.formFields, notes);
            if (input.pages > 0) probes.PAGES_SWITCH = await pagesSwitch(page, notes);
            if (input.lists > 0) probes.LIST_RENDERS = await listsRender(page, notes);
            if (input.game) probes.GAME_RUNS = await gameRuns(page, notes);
        } catch (error) {
            notes.push(`probe error: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
        } finally {
            await page.close().catch(() => undefined);
        }
        return { probes, notes };
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function formsCompiled(page: Page, forms: ProbeInput["formFields"], notes: string[]): Promise<ProbeOutcome> {
    const missing = await page.evaluate((list) => list.flatMap(({ formId, fieldIds }) => {
        const slot = document.querySelector(`[data-andy-form='${formId}'], [data-pf-form-id='${formId}']:not(form)`);
        const form = slot?.querySelector("form");
        if (!form) return [`${formId}: no compiled form`];
        return fieldIds.filter((id) => !form.querySelector(`[name='${id}']`)).map((id) => `${formId}.${id}`);
    }), forms);
    if (missing.length) notes.push(`FORM_COMPILED: missing ${missing.slice(0, 5).join(", ")}`);
    return missing.length === 0 ? "pass" : "fail";
}

async function pagesSwitch(page: Page, notes: string[]): Promise<ProbeOutcome> {
    const ids = await page.evaluate(() => [...document.querySelectorAll("[data-andy-page]")].map((el) => el.getAttribute("data-andy-page") ?? ""));
    const visibleOnly = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-andy-page]")]
        .filter((el) => !el.hidden && getComputedStyle(el).display !== "none").map((el) => el.getAttribute("data-andy-page")));
    let previous: string | null = null;
    for (const id of ids) {
        await page.evaluate((target) => { location.hash = `#/${target}`; }, id);
        await sleep(150);
        const visible = await visibleOnly();
        const state = await page.evaluate((target) => ({
            current: [...document.querySelectorAll(`a[href='#/${target}']`)].every((a) => a.getAttribute("aria-current") === "page"),
            title: document.title,
        }), id);
        if (visible.length !== 1 || visible[0] !== id || !state.current || !state.title.trim()) {
            notes.push(`PAGES_SWITCH: #/${id} shows [${visible.join(",")}], aria-current ${state.current}`);
            return "fail";
        }
        previous = id;
    }
    if (ids.length >= 2 && previous) {
        await page.evaluate(() => history.back());
        await sleep(200);
        const visible = await visibleOnly();
        if (visible.length !== 1 || visible[0] !== ids[ids.length - 2]) {
            notes.push(`PAGES_SWITCH: back shows [${visible.join(",")}]`);
            return "fail";
        }
    }
    return "pass";
}

async function listsRender(page: Page, notes: string[]): Promise<ProbeOutcome> {
    const empty = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-andy-list]")].filter((list) => {
        const items = [...list.children].filter((child) => child.tagName !== "TEMPLATE" && !child.hasAttribute("data-andy-empty"));
        const emptyState = list.querySelector<HTMLElement>(":scope > [data-andy-empty]");
        const emptyVisible = !!emptyState && !emptyState.hidden && getComputedStyle(emptyState).display !== "none";
        return items.length === 0 && !emptyVisible;
    }).map((list) => list.getAttribute("data-andy-list")));
    if (empty.length) notes.push(`LIST_RENDERS: nothing shown in ${empty.join(", ")}`);
    return empty.length === 0 ? "pass" : "fail";
}

async function gameRuns(page: Page, notes: string[]): Promise<ProbeOutcome> {
    const frames = () => page.evaluate(() => (window as unknown as { __probe: { frames: number } }).__probe.frames);
    // Called after the 3 s boot wait. Engines (Phaser, three) drive their loop through
    // requestAnimationFrame too, and the wrapper is installed before any script runs, so a game
    // with no counted frame by now is not running.
    if ((await frames()) === 0) {
        notes.push("GAME_RUNS: no frame callback in the first 3 s");
        return "fail";
    }
    const before = await page.screenshot({ encoding: "base64" });
    await page.keyboard.press("Enter");
    await sleep(600);
    const afterEnter = await page.screenshot({ encoding: "base64" });
    if (afterEnter === before) {
        notes.push("GAME_RUNS: Enter did not change the screen");
        return "fail";
    }
    await page.keyboard.press("KeyP");
    await sleep(300);
    const paused1 = await page.screenshot({ encoding: "base64" });
    await sleep(400);
    const paused2 = await page.screenshot({ encoding: "base64" });
    if (paused1 !== paused2) {
        notes.push("GAME_RUNS: the screen keeps changing after P");
        return "fail";
    }
    return "pass";
}
