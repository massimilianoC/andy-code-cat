/**
 * Captures a public web page in headless Chrome for the web-reference module
 * (docs/specs/WEB_REFERENCE_MODULE.md §3–§4). The page is someone else's, so the posture is strict:
 *
 * - Chrome runs only with its sandbox: as root (where Chrome would need `--no-sandbox`) the capture is
 *   refused. Production use waits for the isolated capturer or a non-root container (STYLE_FROM_URL §4);
 * - one Chrome per process (callers queue; the queue honours their AbortSignal), a fresh browser per
 *   URL with an incognito context: no cookies, cache or storage survive;
 * - ALL browser traffic goes through a per-capture guarded egress proxy (guardedEgressProxy.ts) that
 *   connects only to guard-validated, pinned addresses and caps the transfer at 25 MB;
 * - Chrome's own name resolution is disabled (`--host-resolver-rules`), so nothing can bypass the
 *   proxy by resolving a name itself; WebRTC may not use non-proxied UDP;
 * - request interception (first layer): non-http(s) schemes, data:/blob: navigations, WebSocket,
 *   media, prefetch and pings are aborted; every other request's host goes through the same guard;
 * - downloads are denied; WebSocket is also blocked at the CDP level and stubbed in the page;
 * - 30 s for the whole capture, 15 s for the navigation; a browser still launching when the capture
 *   ends is closed as soon as the launch settles (bounded close, then SIGKILL).
 *
 * Bot walls are never bypassed: no stealth plugins, no fake user agent (Chrome's own, plus the
 * reader's name), no captcha solving. The use case detects walls and reports "unreadable".
 */
import fs from "node:fs";
import puppeteer, { type Browser, type HTTPRequest, type LaunchOptions, type Page } from "puppeteer";
import type { UrlGuard } from "../../domain/webReference/urlGuard";
import {
    STYLE_READER_USER_AGENT,
    WEB_REFERENCE_LIMITS,
    WebCaptureError,
    clampNavigationTimeout,
    type PageCapture,
    type PageCapturer,
} from "../../domain/webReference/WebReference";
import { isSandboxLaunchFailure } from "../capture/captureBrowser";
import { GuardPins, proxiedBrowserArgs, startGuardedEgressProxy, type EgressProxy } from "./guardedEgressProxy";
import { EXTRACT_PAGE, HIDE_CONSENT_OVERLAYS, SCROLL_FOR_LAZY_CONTENT } from "./pageScripts";
import { Semaphore } from "./semaphore";

/** Resource types that are never needed to read a style. */
const BLOCKED_RESOURCE_TYPES = new Set(["media", "websocket", "eventsource", "manifest", "ping", "prefetch", "texttrack", "signedexchange", "cspviolationreport"]);
const JPEG_QUALITY = 70;
const NETWORK_IDLE_CAP_MS = 5_000;
const FONTS_READY_CAP_MS = 3_000;
const WEBSOCKET_URLS = ["ws://*", "wss://*"];
/** How long `browser.close()` may take before the process is killed. */
const CLOSE_TIMEOUT_MS = 3_000;

export const ROOT_REFUSAL =
    "the web-reference capture needs the isolated capturer (STYLE_FROM_URL §4); Chrome will not run unsandboxed as root";

/** A non-root process where Chrome cannot build its sandbox (Docker's default seccomp blocks user namespaces). */
export const SANDBOX_UNAVAILABLE =
    "Chrome's sandbox is not available in this runtime (user namespaces refused); the web-reference capture never runs unsandboxed";

/** One headless Chrome per process for web references. */
export const CHROME_SLOT = new Semaphore(1, () => new WebCaptureError("aborted", "aborted while waiting for the browser"));

export type BrowserLauncher = (options: LaunchOptions) => Promise<Browser>;

export interface PuppeteerWebPageCapturerOptions {
    /** Chrome/Chromium binary; defaults to PUPPETEER_EXECUTABLE_PATH as in PuppeteerCaptureService. */
    executablePath?: string;
    navigationTimeoutMs?: number;
    captureTimeoutMs?: number;
    /** Test seams: they cannot add `--no-sandbox` (no code path does) or widen the guard. */
    launchBrowser?: BrowserLauncher;
    currentUid?: () => number | undefined;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** close() bounded in time; past it, the Chrome process is killed. */
export async function closeBrowserBounded(browser: Browser, timeoutMs = CLOSE_TIMEOUT_MS): Promise<void> {
    const closed = await Promise.race([
        browser.close().then(() => true, () => false),
        delay(timeoutMs).then(() => false),
    ]);
    if (!closed) browser.process()?.kill("SIGKILL");
}

export class PuppeteerWebPageCapturer implements PageCapturer {
    private readonly executablePath: string | undefined;
    private readonly navigationTimeoutMs: number;
    private readonly captureTimeoutMs: number;
    private readonly launchBrowser: BrowserLauncher;
    private readonly currentUid: () => number | undefined;

    constructor(private readonly guard: UrlGuard, options: PuppeteerWebPageCapturerOptions = {}) {
        this.executablePath = options.executablePath ?? process.env.PUPPETEER_EXECUTABLE_PATH;
        this.navigationTimeoutMs = clampNavigationTimeout(options.navigationTimeoutMs ?? WEB_REFERENCE_LIMITS.navigationTimeoutMs);
        this.captureTimeoutMs = options.captureTimeoutMs ?? WEB_REFERENCE_LIMITS.captureTimeoutMs;
        this.launchBrowser = options.launchBrowser ?? ((launchOptions) => puppeteer.launch(launchOptions));
        this.currentUid = options.currentUid ?? (() => (typeof process.getuid === "function" ? process.getuid() : undefined));
    }

    async capture(url: string, options: { signal?: AbortSignal } = {}): Promise<PageCapture> {
        // Fail closed: as root Chrome only starts without its sandbox, and that is not allowed here.
        if (this.currentUid() === 0) throw new WebCaptureError("unavailable", ROOT_REFUSAL);

        const release = await CHROME_SLOT.acquire(options.signal);
        const started = Date.now();
        let proxy: EgressProxy | null = null;
        let launching: Promise<Browser> | null = null;
        let launched: Browser | null = null;
        try {
            const pins = new GuardPins(this.guard);
            proxy = await startGuardedEgressProxy({ pins, maxTransferBytes: WEB_REFERENCE_LIMITS.maxTransferBytes });
            const activeProxy = proxy;
            // The deadline starts once the slot is ours: time spent queueing is not capture time.
            const deadline = AbortSignal.timeout(this.captureTimeoutMs);
            const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
            const abortReason = () => (options.signal?.aborted
                ? new WebCaptureError("aborted", "aborted by the caller")
                : new WebCaptureError("timeout", `capture took longer than ${this.captureTimeoutMs} ms`));
            let blockedRequests = 0;

            const aborted = new Promise<never>((_, reject) => {
                if (signal.aborted) reject(abortReason());
                else signal.addEventListener("abort", () => reject(abortReason()), { once: true });
            });

            const work = (async (): Promise<PageCapture> => {
                if (this.executablePath && !fs.existsSync(this.executablePath)) {
                    throw new WebCaptureError("unavailable", `no browser at ${this.executablePath}`);
                }
                launching = this.launchBrowser(this.launchOptions(activeProxy));
                const browser = await launching.catch((error: unknown) => {
                    // Not a failure of this page: the server cannot render any (CAPTURE_UNAVAILABLE_REASON).
                    if (isSandboxLaunchFailure(error)) throw new WebCaptureError("unavailable", SANDBOX_UNAVAILABLE);
                    throw error;
                });
                launched = browser;
                if (signal.aborted) throw abortReason();
                const context = await browser.createBrowserContext({ downloadBehavior: { policy: "deny" } });
                const page = await context.newPage();
                await this.preparePage(page, browser, pins, () => { blockedRequests++; }, (host, reason) => {
                    if (activeProxy.stats.refused.length < 10 && !activeProxy.stats.refused.some((r) => r.host === host)) activeProxy.stats.refused.push({ host, reason });
                });

                let response;
                try {
                    response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: this.navigationTimeoutMs });
                } catch (error) {
                    const host = new URL(url).hostname;
                    const refused = activeProxy.stats.refused.find((r) => r.host === host);
                    if (refused) throw new WebCaptureError("refused", refused.reason);
                    const message = error instanceof Error ? error.message : String(error);
                    throw new WebCaptureError(/timeout/i.test(message) ? "timeout" : "navigation", message);
                }

                await this.settle(page);
                // Untrusted: the script ran in the page's own world. The use case validates it.
                const extraction: unknown = await page.evaluate(`(${EXTRACT_PAGE})(${JSON.stringify({
                    maxHeight: WEB_REFERENCE_LIMITS.maxFullPageHeight,
                    maxElements: 4000,
                    maxImages: WEB_REFERENCE_LIMITS.maxImages,
                    textChars: WEB_REFERENCE_LIMITS.textSampleChars,
                })})`);
                const documentHeight = Number((extraction as { documentHeight?: unknown } | null)?.documentHeight);
                const screenshots = await this.shoot(page, Number.isFinite(documentHeight) ? documentHeight : 0);

                return {
                    finalUrl: page.url(),
                    status: response?.status() ?? 0,
                    headers: response?.headers() ?? {},
                    extraction,
                    screenshots,
                    trace: {
                        durationMs: Date.now() - started,
                        transferBytes: activeProxy.stats.transferBytes,
                        transferCapReached: activeProxy.stats.transferCapReached,
                        blockedRequests,
                        refusedHosts: activeProxy.stats.refused.slice(0, 10),
                    },
                };
            })();
            work.catch(() => undefined); // when the abort wins the race, the work's later failure is expected

            return await Promise.race([work, aborted]);
        } catch (error) {
            if (error instanceof WebCaptureError) throw error;
            throw new WebCaptureError("browser", error instanceof Error ? error.message : String(error));
        } finally {
            // A browser still launching is closed as soon as the launch settles. The Chrome slot is
            // held until the browser is really gone, so no second Chrome starts in the meantime.
            const pendingLaunch = launching as Promise<Browser> | null;
            const closing = pendingLaunch
                ? pendingLaunch.then((browser) => closeBrowserBounded(browser), () => undefined)
                : Promise.resolve();
            void closing.finally(release);
            if (launched) await closing; // bounded: close() or SIGKILL after CLOSE_TIMEOUT_MS
            await (proxy as EgressProxy | null)?.close();
        }
    }

    private launchOptions(proxy: EgressProxy): LaunchOptions {
        return {
            headless: true,
            executablePath: this.executablePath,
            // Never `--no-sandbox`: see ROOT_REFUSAL.
            args: [
                // Chrome never resolves a name itself: only the proxy does, through the guard.
                ...proxiedBrowserArgs(proxy.url),
                "--disable-background-networking",
                "--disable-component-update",
                "--disable-default-apps",
                "--disable-extensions",
                "--disable-sync",
                "--no-first-run",
                "--mute-audio",
            ],
        };
    }

    private async preparePage(
        page: Page,
        browser: Browser,
        pins: GuardPins,
        onBlocked: () => void,
        onRefused: (host: string, reason: string) => void,
    ): Promise<void> {
        await page.setUserAgent(`${await browser.userAgent()} ${STYLE_READER_USER_AGENT}`);
        await page.setViewport({ ...WEB_REFERENCE_LIMITS.desktopViewport });
        // The site's default look, whatever the host OS prefers (headless Chrome follows it).
        await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
        await page.evaluateOnNewDocument("window.WebSocket = function () { throw new Error('WebSocket is disabled'); };");
        const cdp = await page.createCDPSession();
        await cdp.send("Network.enable");
        await cdp.send("Network.setBlockedURLs", { urls: WEBSOCKET_URLS });
        // Neither the stub nor this rule reaches a dedicated worker (measured: a worker's WebSocket
        // gets out). Its traffic still goes only through the guarded proxy, which is the boundary:
        // public, validated, pinned destinations, counted in the transfer cap.

        await page.setRequestInterception(true);
        page.on("request", (request: HTTPRequest) => {
            void this.screenRequest(request, pins, onBlocked, onRefused);
        });
    }

    /** First layer: scheme, resource type and the guard on the host. The proxy enforces it again. */
    private async screenRequest(
        request: HTTPRequest,
        pins: GuardPins,
        onBlocked: () => void,
        onRefused: (host: string, reason: string) => void,
    ): Promise<void> {
        const abort = () => { onBlocked(); return request.abort("blockedbyclient").catch(() => undefined); };
        const proceed = () => request.continue().catch(() => undefined);
        if (request.isInterceptResolutionHandled()) return;

        let target: URL;
        try {
            target = new URL(request.url());
        } catch {
            await abort();
            return;
        }
        if (target.protocol === "data:" || target.protocol === "blob:") {
            // Inline resources are fine; navigating the page to them is not.
            if (request.isNavigationRequest()) await abort();
            else await proceed();
            return;
        }
        if (target.protocol !== "http:" && target.protocol !== "https:") { await abort(); return; }
        if (BLOCKED_RESOURCE_TYPES.has(request.resourceType())) { await abort(); return; }

        const port = target.port ? Number(target.port) : target.protocol === "https:" ? 443 : 80;
        const verdict = await pins.check(target.hostname, port, target.protocol);
        if (!verdict.ok) {
            onRefused(target.hostname, verdict.reason);
            await abort();
            return;
        }
        await proceed();
    }

    /** Before measuring: consent layers hidden, lazy content loaded, network quiet, fonts ready (all capped). */
    private async settle(page: Page): Promise<void> {
        await page.waitForNetworkIdle({ idleTime: 500, timeout: NETWORK_IDLE_CAP_MS }).catch(() => undefined);
        await page.evaluate(HIDE_CONSENT_OVERLAYS).catch(() => undefined);
        await page.evaluate(`(${SCROLL_FOR_LAZY_CONTENT})(${WEB_REFERENCE_LIMITS.maxFullPageHeight * 2}, 120)`).catch(() => undefined);
        await page.waitForNetworkIdle({ idleTime: 500, timeout: NETWORK_IDLE_CAP_MS }).catch(() => undefined);
        await page.evaluate(`Promise.race([document.fonts.ready.then(function () { return true; }), new Promise(function (r) { setTimeout(r, ${FONTS_READY_CAP_MS}); })])`).catch(() => undefined);
        // A banner that arrived late.
        await page.evaluate(HIDE_CONSENT_OVERLAYS).catch(() => undefined);
    }

    private async shoot(page: Page, documentHeight: number): Promise<PageCapture["screenshots"]> {
        const { desktopViewport, mobileViewport, maxFullPageHeight } = WEB_REFERENCE_LIMITS;
        await page.evaluate("window.scrollTo(0, 0)");
        const desktop = Buffer.from(await page.screenshot({ type: "jpeg", quality: JPEG_QUALITY }));
        const height = Math.max(desktopViewport.height, Math.min(documentHeight || desktopViewport.height, maxFullPageHeight));
        const desktopFullPage = Buffer.from(await page.screenshot({
            type: "jpeg",
            quality: JPEG_QUALITY,
            clip: { x: 0, y: 0, width: desktopViewport.width, height },
            captureBeyondViewport: true,
        }));
        // Mobile: the same page re-laid out at phone width. isMobile/hasTouch stay false on purpose:
        // Puppeteer reloads the page when either changes; width media queries apply without a reload.
        await page.setViewport({ ...mobileViewport, deviceScaleFactor: 2, isMobile: false, hasTouch: false });
        await delay(800);
        await page.evaluate("window.scrollTo(0, 0)");
        const mobile = Buffer.from(await page.screenshot({ type: "jpeg", quality: JPEG_QUALITY }));
        return { desktop, desktopFullPage, mobile };
    }
}
