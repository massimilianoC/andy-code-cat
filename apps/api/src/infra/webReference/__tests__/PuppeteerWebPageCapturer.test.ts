/**
 * Capturer lifecycle without a real browser: fail closed as root, no Chrome left behind when the
 * capture ends during the launch, bounded close, one Chrome per process. The launcher is a fake.
 */
import type { Browser } from "puppeteer";
import { describe, expect, it, vi } from "vitest";
import { WebCaptureError } from "../../../domain/webReference/WebReference";
import { CHROME_SLOT, closeBrowserBounded, PuppeteerWebPageCapturer, ROOT_REFUSAL, SANDBOX_UNAVAILABLE } from "../PuppeteerWebPageCapturer";
import { Semaphore } from "../semaphore";
import { fixtureGuard } from "./fixtureServer";

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

interface FakeBrowser { browser: Browser; close: ReturnType<typeof vi.fn>; kill: ReturnType<typeof vi.fn> }

function fakeBrowser(options: { closeHangs?: boolean; onClose?: () => void } = {}): FakeBrowser {
    const kill = vi.fn();
    const close = vi.fn(() => {
        options.onClose?.();
        return options.closeHangs ? new Promise<void>(() => undefined) : Promise.resolve();
    });
    const browser = {
        close,
        process: () => ({ kill }),
        userAgent: async () => "HeadlessChrome",
        createBrowserContext: async () => { throw new Error("fake browser: no context"); },
    } as unknown as Browser;
    return { browser, close, kill };
}

async function captureError(promise: Promise<unknown>): Promise<WebCaptureError> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof WebCaptureError) return error;
        throw error;
    }
    throw new Error("expected a WebCaptureError");
}

describe("PuppeteerWebPageCapturer lifecycle", () => {
    it("refuses to run as root (Chrome would need --no-sandbox) and never launches", async () => {
        const launchBrowser = vi.fn();
        const capturer = new PuppeteerWebPageCapturer(fixtureGuard(), { executablePath: process.execPath, launchBrowser, currentUid: () => 0 });
        const error = await captureError(capturer.capture("http://fixture.test/"));
        expect(error.code).toBe("unavailable");
        expect(error.message).toBe(ROOT_REFUSAL);
        expect(launchBrowser).not.toHaveBeenCalled();
    });

    it("reports a runtime without Chrome's sandbox as unavailable, launched once and never unsandboxed", async () => {
        const launchBrowser = vi.fn().mockRejectedValue(new Error("Failed to launch the browser process!\nsetuid sandbox: failed to move to new namespaces"));
        const capturer = new PuppeteerWebPageCapturer(fixtureGuard(), { executablePath: process.execPath, launchBrowser, currentUid: () => 1000 });
        const error = await captureError(capturer.capture("http://fixture.test/"));
        expect(error.code).toBe("unavailable");
        expect(error.message).toBe(SANDBOX_UNAVAILABLE);
        expect(launchBrowser).toHaveBeenCalledTimes(1);
        const args = (launchBrowser.mock.calls[0] as unknown as [{ args: string[] }])[0].args;
        expect(args.some((arg) => /no-sandbox|setuid-sandbox/.test(arg))).toBe(false);
    });

    it("never passes --no-sandbox to Chrome", async () => {
        const fake = fakeBrowser();
        const launchBrowser = vi.fn(async () => fake.browser);
        const capturer = new PuppeteerWebPageCapturer(fixtureGuard(), { executablePath: process.execPath, launchBrowser, currentUid: () => 1000 });
        await captureError(capturer.capture("http://fixture.test/"));
        const args = (launchBrowser.mock.calls[0] as unknown as [{ args: string[] }])[0].args;
        expect(args.some((arg) => /no-sandbox|setuid-sandbox/.test(arg))).toBe(false);
        expect(args).toContain("--proxy-bypass-list=<-loopback>");
        expect(fake.close).toHaveBeenCalledTimes(1);
    });

    it("an abort during the launch returns at once and closes the browser when the launch settles", async () => {
        const fake = fakeBrowser();
        let resolveLaunch: (browser: Browser) => void = () => undefined;
        const launchBrowser = vi.fn(() => new Promise<Browser>((resolve) => { resolveLaunch = resolve; }));
        const capturer = new PuppeteerWebPageCapturer(fixtureGuard(), { executablePath: process.execPath, launchBrowser, currentUid: () => 1000 });
        const controller = new AbortController();
        const pending = capturer.capture("http://fixture.test/", { signal: controller.signal });
        await delay(30);
        controller.abort();
        const started = Date.now();
        expect((await captureError(pending)).code).toBe("aborted");
        expect(Date.now() - started).toBeLessThan(500);
        expect(fake.close).not.toHaveBeenCalled();

        // The slot stays taken until the late browser is gone: no second Chrome meanwhile.
        expect(CHROME_SLOT.pending).toBe(0);
        const next = CHROME_SLOT.acquire();
        let acquired = false;
        void next.then(() => { acquired = true; });
        await delay(20);
        expect(acquired).toBe(false);

        resolveLaunch(fake.browser);
        await delay(20);
        expect(fake.close).toHaveBeenCalledTimes(1);
        (await next)();
        expect(acquired).toBe(true);
    });

    it("a close that hangs is cut by SIGKILL", async () => {
        const fake = fakeBrowser({ closeHangs: true });
        await closeBrowserBounded(fake.browser, 30);
        expect(fake.kill).toHaveBeenCalledWith("SIGKILL");
    });

    it("one Chrome per process: concurrent captures queue", async () => {
        let alive = 0;
        let maxAlive = 0;
        const launchBrowser = vi.fn(async () => {
            alive++;
            maxAlive = Math.max(maxAlive, alive);
            await delay(30);
            return fakeBrowser({ onClose: () => { alive--; } }).browser;
        });
        const capturer = new PuppeteerWebPageCapturer(fixtureGuard(), { executablePath: process.execPath, launchBrowser, currentUid: () => 1000 });
        const errors = await Promise.all([1, 2, 3].map(() => captureError(capturer.capture("http://fixture.test/"))));
        expect(errors.map((e) => e.code)).toEqual(["browser", "browser", "browser"]);
        expect(launchBrowser).toHaveBeenCalledTimes(3);
        expect(maxAlive).toBe(1);
    });

    it("a caller waiting for the browser can abort and leaves the queue", async () => {
        const release = await CHROME_SLOT.acquire();
        const controller = new AbortController();
        const launchBrowser = vi.fn();
        const capturer = new PuppeteerWebPageCapturer(fixtureGuard(), { executablePath: process.execPath, launchBrowser, currentUid: () => 1000 });
        const waiting = capturer.capture("http://fixture.test/", { signal: controller.signal });
        await delay(10);
        expect(CHROME_SLOT.pending).toBe(1);
        controller.abort();
        expect((await captureError(waiting)).code).toBe("aborted");
        expect(CHROME_SLOT.pending).toBe(0);
        expect(launchBrowser).not.toHaveBeenCalled();
        release();
    });
});

describe("Semaphore", () => {
    it("grants in order, releases once, honours abort", async () => {
        const semaphore = new Semaphore(1, () => new Error("aborted"));
        const first = await semaphore.acquire();
        const order: string[] = [];
        const second = semaphore.acquire().then((release) => { order.push("second"); return release; });
        const controller = new AbortController();
        const third = semaphore.acquire(controller.signal).then(() => order.push("third"), () => order.push("third aborted"));
        controller.abort();
        await third;
        first();
        first(); // idempotent
        (await second)();
        expect(order).toEqual(["third aborted", "second"]);
        expect(semaphore.pending).toBe(0);
    });
});
