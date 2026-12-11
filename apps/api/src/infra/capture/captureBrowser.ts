/**
 * How page capture starts headless Chromium (thumbnails, JPG/PDF exports, stress probes). The pages
 * are user- and AI-generated HTML with JavaScript on, rendered inside the API container, which holds
 * the database URI and the provider keys (docs/project/KNOWN_ISSUES.md, "Page capture").
 *
 * - Never as root in production. The image's entrypoint drops to the `node` user
 *   (apps/api/docker-entrypoint.sh); as root Chromium only starts without its sandbox, so a root
 *   process refuses to capture when NODE_ENV is "production". Elsewhere (the dev stack runs as root)
 *   it captures unsandboxed and says so once.
 * - Chromium's own sandbox whenever the runtime allows it. It needs unprivileged user namespaces,
 *   which Docker's default seccomp profile blocks; the first launch of the process tries the sandbox
 *   and, if Chromium cannot create it, this process launches with `--no-sandbox` from then on (still
 *   as a non-root user) and logs it once. Granting the namespaces (a seccomp profile) is an operator
 *   choice, see docs/guides/LOCAL_DOCKER_START.md; `--cap-add=SYS_ADMIN` is never the answer.
 * - No extensions, first-run, sync, component updates or background networking.
 *
 * The network boundary (the guarded egress proxy, request screening) is in captureNetwork.ts.
 */
import puppeteer, { type Browser, type LaunchOptions } from "puppeteer";

export const ROOT_CAPTURE_REFUSAL =
    "page capture will not start Chromium as root in production (it would run without its sandbox): " +
    "run the API as a non-root user, as the image's entrypoint does";

/** Flags every capture browser gets, sandboxed or not. */
export const CAPTURE_HARDENING_ARGS: readonly string[] = Object.freeze([
    "--disable-extensions",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-component-update",
    "--disable-background-networking",
]);

const NO_SANDBOX_ARGS = ["--no-sandbox", "--disable-setuid-sandbox"];

export type CaptureBrowserLauncher = (options: LaunchOptions) => Promise<Browser>;

export interface LaunchCaptureBrowserDeps {
    launch?: CaptureBrowserLauncher;
    uid?: () => number | undefined;
    nodeEnv?: string;
    log?: (message: string) => void;
}

/** What this process learned about the sandbox: probed on the first non-root launch. */
let sandboxState: "unknown" | "available" | "unavailable" = "unknown";
let rootWarned = false;

/** Test seam: forget what the probe learned. */
export function resetCaptureSandboxProbe(): void {
    sandboxState = "unknown";
    rootWarned = false;
}

/** Chromium exited because it could not build its sandbox (namespaces refused, setuid helper failed). */
export function isSandboxLaunchFailure(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    // Chromium's own sandbox messages only: "zygote" alone also appears in unrelated launch failures
    // (out of memory, a missing library), which must not switch the sandbox off (B4b review N1).
    return /no usable sandbox|setuid sandbox|suid sandbox|move to new (user |pid )?namespace|unshare.*(operation not permitted|EPERM)|credentials\.cc.*operation not permitted/i.test(message);
}

function currentUid(): number | undefined {
    return typeof process.getuid === "function" ? process.getuid() : undefined;
}

/**
 * Launches a capture browser with `args` (the caller's network and page flags) on top of the
 * hardening flags. Resolves with the browser and whether Chromium's sandbox is on.
 */
export async function launchCaptureBrowser(
    args: readonly string[],
    deps: LaunchCaptureBrowserDeps = {},
): Promise<{ browser: Browser; sandboxed: boolean }> {
    const launch = deps.launch ?? ((options: LaunchOptions) => puppeteer.launch(options));
    const log = deps.log ?? ((message: string) => console.warn(message));
    const base: LaunchOptions = {
        headless: true,
        args: [...CAPTURE_HARDENING_ARGS, ...args],
        ...(process.env.PUPPETEER_EXECUTABLE_PATH ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH } : {}),
    };
    const unsandboxed = (): LaunchOptions => ({ ...base, args: [...NO_SANDBOX_ARGS, ...(base.args ?? [])] });

    if ((deps.uid ?? currentUid)() === 0) {
        if ((deps.nodeEnv ?? process.env.NODE_ENV) === "production") throw new Error(ROOT_CAPTURE_REFUSAL);
        if (!rootWarned) {
            rootWarned = true;
            log("[capture] running as root outside production: Chromium starts without its sandbox");
        }
        return { browser: await launch(unsandboxed()), sandboxed: false };
    }

    if (sandboxState !== "unavailable") {
        try {
            const browser = await launch(base);
            sandboxState = "available";
            return { browser, sandboxed: true };
        } catch (error) {
            if (!isSandboxLaunchFailure(error)) throw error;
            sandboxState = "unavailable";
            log("[capture] Chromium's sandbox is not available in this runtime (user namespaces refused): " +
                "captures run with --no-sandbox as a non-root user");
        }
    }
    return { browser: await launch(unsandboxed()), sandboxed: false };
}
