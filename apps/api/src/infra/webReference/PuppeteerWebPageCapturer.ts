/**
 * Captures a public web page in headless Chrome for the web-reference module
 * (docs/specs/WEB_REFERENCE_MODULE.md §4). Browser launch as in PuppeteerCaptureService; the network
 * posture is different, because here the page is someone else's:
 *
 * - one fresh browser per URL, with an incognito context: no cookies, cache or storage survive;
 * - ALL browser traffic goes through a per-capture guarded egress proxy (guardedEgressProxy.ts) that
 *   connects only to guard-validated, pinned addresses and caps the transfer at 25 MB;
 * - Chrome's own name resolution is disabled (`--host-resolver-rules`), so nothing can bypass the
 *   proxy by resolving a name itself; WebRTC may not use non-proxied UDP;
 * - request interception (first layer): non-http(s) schemes, data:/blob: navigations, WebSocket,
 *   media, prefetch and pings are aborted; every other request's host goes through the same guard;
 * - downloads are denied; WebSocket is also blocked at the CDP level and stubbed in the page;
 * - 30 s for the whole capture, 15 s for the navigation.
 *
 * Bot walls are never bypassed: no stealth plugins, no fake user agent (Chrome's own, plus the
 * reader's name), no captcha solving. The use case detects walls and reports "unreadable".
 */
import fs from "node:fs";
import puppeteer, { type Browser, type HTTPRequest, type Page } from "puppeteer";
import type { UrlGuard } from "../../domain/webReference/urlGuard";
import {
    STYLE_READER_USER_AGENT,
    WEB_REFERENCE_LIMITS,
    WebCaptureError,
    clampNavigationTimeout,
    type PageCapture,
    type PageCapturer,
    type PageExtraction,
} from "../../domain/webReference/WebReference";
import { GuardPins, startGuardedEgressProxy, type EgressProxy } from "./guardedEgressProxy";
import { EXTRACT_PAGE, HIDE_CONSENT_OVERLAYS, SCROLL_FOR_LAZY_CONTENT } from "./pageScripts";

/** Resource types that are never needed to read a style. */
const BLOCKED_RESOURCE_TYPES = new Set(["media", "websocket", "eventsource", "manifest", "ping", "prefetch", "texttrack", "signedexchange", "cspviolationreport"]);
const JPEG_QUALITY = 70;
const NETWORK_IDLE_CAP_MS = 5_000;
const FONTS_READY_CAP_MS = 3_000;

export interface PuppeteerWebPageCapturerOptions {
    /** Chrome/Chromium binary; defaults to PUPPETEER_EXECUTABLE_PATH as in PuppeteerCaptureService. */
    executablePath?: string;
    navigationTimeoutMs?: number;
    captureTimeoutMs?: number;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export class PuppeteerWebPageCapturer implements PageCapturer {
    private readonly executablePath: string | undefined;
    private readonly navigationTimeoutMs: number;
    private readonly captureTimeoutMs: number;

    constructor(private readonly guard: UrlGuard, options: PuppeteerWebPageCapturerOptions = {}) {
        this.executablePath = options.executablePath ?? process.env.PUPPETEER_EXECUTABLE_PATH;
        this.navigationTimeoutMs = clampNavigationTimeout(options.navigationTimeoutMs ?? WEB_REFERENCE_LIMITS.navigationTimeoutMs);
        this.captureTimeoutMs = options.captureTimeoutMs ?? WEB_REFERENCE_LIMITS.captureTimeoutMs;
    }

    async capture(url: string, options: { signal?: AbortSignal } = {}): Promise<PageCapture> {
        const started = Date.now();
        const pins = new GuardPins(this.guard);
        const proxy = await startGuardedEgressProxy({ pins, maxTransferBytes: WEB_REFERENCE_LIMITS.maxTransferBytes });
        const deadline = AbortSignal.timeout(this.captureTimeoutMs);
        const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
        let browser: Browser | null = null;
        let blockedRequests = 0;

        const aborted = new Promise<never>((_, reject) => {
            const onAbort = () => reject(options.signal?.aborted
                ? new WebCaptureError("aborted", "aborted by the caller")
                : new WebCaptureError("timeout", `capture took longer than ${this.captureTimeoutMs} ms`));
            if (signal.aborted) onAbort();
            else signal.addEventListener("abort", onAbort, { once: true });
        });

        const work = (async (): Promise<PageCapture> => {
            browser = await this.launch(proxy);
            const context = await browser.createBrowserContext({ downloadBehavior: { policy: "deny" } });
            const page = await context.newPage();
            await this.preparePage(page, browser, pins, () => { blockedRequests++; }, (host, reason) => {
                if (proxy.stats.refused.length < 10 && !proxy.stats.refused.some((r) => r.host === host)) proxy.stats.refused.push({ host, reason });
            });

            let response;
            try {
                response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: this.navigationTimeoutMs });
            } catch (error) {
                const host = new URL(url).hostname;
                const refused = proxy.stats.refused.find((r) => r.host === host);
                if (refused) throw new WebCaptureError("refused", refused.reason);
                const message = error instanceof Error ? error.message : String(error);
                throw new WebCaptureError(/timeout/i.test(message) ? "timeout" : "navigation", message);
            }

            await this.settle(page);
            const extraction = await page.evaluate(`(${EXTRACT_PAGE})(${JSON.stringify({
                maxHeight: WEB_REFERENCE_LIMITS.maxFullPageHeight,
                maxElements: 4000,
                maxImages: WEB_REFERENCE_LIMITS.maxImages,
                textChars: WEB_REFERENCE_LIMITS.textSampleChars,
            })})`) as PageExtraction;
            const screenshots = await this.shoot(page, extraction.documentHeight);

            return {
                finalUrl: page.url(),
                status: response?.status() ?? 0,
                headers: response?.headers() ?? {},
                extraction,
                screenshots,
                trace: {
                    durationMs: Date.now() - started,
                    transferBytes: proxy.stats.transferBytes,
                    transferCapReached: proxy.stats.transferCapReached,
                    blockedRequests,
                    refusedHosts: proxy.stats.refused.slice(0, 10),
                },
            };
        })();
        work.catch(() => undefined); // when the abort wins the race, the work's later failure is expected

        try {
            return await Promise.race([work, aborted]);
        } catch (error) {
            if (error instanceof WebCaptureError) throw error;
            throw new WebCaptureError("browser", error instanceof Error ? error.message : String(error));
        } finally {
            const opened = browser as Browser | null;
            if (opened) await opened.close().catch(() => opened.process()?.kill("SIGKILL"));
            await proxy.close();
        }
    }

    private async launch(proxy: EgressProxy): Promise<Browser> {
        if (this.executablePath && !fs.existsSync(this.executablePath)) {
            throw new WebCaptureError("browser", `no browser at ${this.executablePath}`);
        }
        // Chrome cannot use its sandbox as root (the API container runs as root): the same
        // `--no-sandbox` as PuppeteerCaptureService there; elsewhere the sandbox stays on.
        const runsAsRoot = typeof process.getuid === "function" && process.getuid() === 0;
        return puppeteer.launch({
            headless: true,
            executablePath: this.executablePath,
            args: [
                ...(runsAsRoot ? ["--no-sandbox", "--disable-setuid-sandbox"] : []),
                `--proxy-server=${proxy.url}`,
                "--proxy-bypass-list=<-loopback>",
                // Chrome never resolves a name itself: only the proxy does, through the guard.
                "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
                "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
                "--webrtc-ip-handling-policy=disable_non_proxied_udp",
                "--disable-background-networking",
                "--disable-component-update",
                "--disable-default-apps",
                "--disable-extensions",
                "--disable-sync",
                "--no-first-run",
                "--mute-audio",
            ],
        });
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
        await cdp.send("Network.setBlockedURLs", { urls: ["ws://*", "wss://*"] });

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
        // Mobile: the same page re-laid out at phone width (no reload: no second download).
        await page.setViewport({ ...mobileViewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await delay(800);
        await page.evaluate("window.scrollTo(0, 0)");
        const mobile = Buffer.from(await page.screenshot({ type: "jpeg", quality: JPEG_QUALITY }));
        return { desktop, desktopFullPage, mobile };
    }
}
