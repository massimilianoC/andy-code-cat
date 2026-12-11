import type { Browser, LaunchOptions } from "puppeteer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    CAPTURE_HARDENING_ARGS,
    ROOT_CAPTURE_REFUSAL,
    launchCaptureBrowser,
    resetCaptureSandboxProbe,
} from "../captureBrowser";

const fakeBrowser = {} as Browser;
const argsOf = (launch: ReturnType<typeof vi.fn>, call: number) => ((launch.mock.calls[call] as [LaunchOptions])[0].args ?? []);
const noSandbox = (args: string[]) => args.some((arg) => /no-sandbox|setuid-sandbox/.test(arg));
const log = () => undefined;

describe("launchCaptureBrowser", () => {
    beforeEach(() => resetCaptureSandboxProbe());

    it("refuses to start Chromium as root in production, without launching", async () => {
        const launch = vi.fn(async () => fakeBrowser);
        await expect(launchCaptureBrowser([], { launch, uid: () => 0, nodeEnv: "production", log })).rejects.toThrow(ROOT_CAPTURE_REFUSAL);
        expect(launch).not.toHaveBeenCalled();
    });

    it("as root outside production starts unsandboxed (the dev stack)", async () => {
        const launch = vi.fn(async () => fakeBrowser);
        const result = await launchCaptureBrowser(["--x"], { launch, uid: () => 0, nodeEnv: "development", log });
        expect(result.sandboxed).toBe(false);
        expect(noSandbox(argsOf(launch, 0))).toBe(true);
    });

    it("as a non-root user tries the sandbox first, with the hardening flags and the caller's", async () => {
        const launch = vi.fn(async () => fakeBrowser);
        const result = await launchCaptureBrowser(["--proxy-server=http://127.0.0.1:1"], { launch, uid: () => 1000, nodeEnv: "production", log });
        expect(result).toEqual({ browser: fakeBrowser, sandboxed: true });
        const args = argsOf(launch, 0);
        expect(noSandbox(args)).toBe(false);
        for (const flag of CAPTURE_HARDENING_ARGS) expect(args).toContain(flag);
        expect(args).toContain("--disable-extensions");
        expect(args).toContain("--no-first-run");
        expect(args).toContain("--proxy-server=http://127.0.0.1:1");
    });

    it("falls back to --no-sandbox (non-root) when Chromium cannot build its sandbox, and remembers it", async () => {
        const launch = vi.fn()
            .mockRejectedValueOnce(new Error("Failed to launch the browser process!\nZygote process exited prematurely (setuid sandbox: failed to move to new namespaces)"))
            .mockResolvedValue(fakeBrowser);
        const messages: string[] = [];
        const first = await launchCaptureBrowser([], { launch, uid: () => 1000, nodeEnv: "production", log: (m) => messages.push(m) });
        expect(first.sandboxed).toBe(false);
        expect(launch).toHaveBeenCalledTimes(2);
        expect(noSandbox(argsOf(launch, 1))).toBe(true);
        expect(messages).toHaveLength(1);

        const second = await launchCaptureBrowser([], { launch, uid: () => 1000, nodeEnv: "production", log: (m) => messages.push(m) });
        expect(second.sandboxed).toBe(false);
        expect(launch).toHaveBeenCalledTimes(3); // straight to the fallback, no second probe
        expect(noSandbox(argsOf(launch, 2))).toBe(true);
        expect(messages).toHaveLength(1);
    });

    it("a zygote crash without a sandbox message is not taken for a missing sandbox (review N1)", async () => {
        const launch = vi.fn().mockRejectedValue(new Error("Failed to launch the browser process!\n[1:1:ERROR:zygote_host_impl_linux.cc(273)] Failed to adjust OOM score of renderer"));
        await expect(launchCaptureBrowser([], { launch, uid: () => 1000, nodeEnv: "production", log })).rejects.toThrow(/OOM/);
        expect(launch).toHaveBeenCalledTimes(1);
    });

    it("a launch failure unrelated to the sandbox is thrown, never retried unsandboxed", async () => {
        const launch = vi.fn().mockRejectedValue(new Error("Browser was not found at the configured executablePath"));
        await expect(launchCaptureBrowser([], { launch, uid: () => 1000, nodeEnv: "production", log })).rejects.toThrow(/not found/);
        expect(launch).toHaveBeenCalledTimes(1);
    });
});
