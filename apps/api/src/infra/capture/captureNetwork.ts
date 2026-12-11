/**
 * The network boundary of page capture. A generated page could otherwise make Chromium fetch
 * `http://mongodb:27017`, the API on 127.0.0.1, a LAN router or the cloud metadata address
 * (169.254.169.254) and show the answer in the thumbnail (SSRF through a screenshot).
 *
 * It reuses the web-reference module's boundary (docs/specs/WEB_REFERENCE_MODULE.md §3):
 * - every connection of the browser goes through a per-capture guarded egress proxy that connects only
 *   to addresses the guard validated, pinned (no DNS rebinding), and caps the transfer;
 * - the guard is the public-web one (http on 80, https on 443, public addresses only), with ONE
 *   exception: the API's own public origin (`PUBLIC_API_BASE_URL`), where saved pages load their
 *   media (`/p/media/:assetId`). That origin is what every visitor's browser reaches anyway, so
 *   allowing it whatever it resolves to (split DNS, `localhost:4000` in development) adds nothing an
 *   anonymous visitor could not do;
 * - request interception is the first layer: http(s) requests go through the same pinned verdicts,
 *   inline `data:`/`blob:` resources pass, every other scheme (file:, chrome:, …) is aborted.
 */
import type { HTTPRequest } from "puppeteer";
import { parseIp } from "../../domain/webReference/ipAddress";
import { PUBLIC_WEB_POLICY, UrlGuard, type GuardVerdict, type HostResolver } from "../../domain/webReference/urlGuard";
import { dnsHostResolver } from "../webReference/dnsHostResolver";
import type { GuardPins, HostGuard } from "../webReference/guardedEgressProxy";

/** Bytes a capture may download in all; past it connections are cut and the page is captured as it stands. */
export const CAPTURE_MAX_TRANSFER_BYTES = 50 * 1024 * 1024;

interface Origin { scheme: "http:" | "https:"; hostname: string; port: number }

function parseOrigin(raw: string): Origin | null {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return {
        scheme: url.protocol,
        hostname: url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, ""),
        port: url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
    };
}

function originKey(origin: Origin): string {
    return `${origin.scheme}//${origin.hostname}:${origin.port}`;
}

/**
 * The public-web guard plus a fixed list of origins of this installation (scheme, host and port
 * exactly), which are allowed whatever they resolve to. The connection is still pinned to the
 * address resolved here.
 */
export class OwnOriginGuard implements HostGuard {
    private readonly own: Set<string>;

    constructor(
        private readonly guard: HostGuard,
        private readonly resolveHost: HostResolver,
        ownOrigins: readonly string[],
    ) {
        this.own = new Set(ownOrigins.map(parseOrigin).filter((o): o is Origin => o !== null).map(originKey));
    }

    async checkHost(hostname: string, port: number, scheme: "http:" | "https:" = "https:"): Promise<GuardVerdict> {
        const target: Origin = { scheme, hostname: hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, ""), port };
        if (!this.own.has(originKey(target))) return this.guard.checkHost(hostname, port, scheme);

        const literal = parseIp(target.hostname);
        let addresses: string[];
        try {
            addresses = literal ? [target.hostname] : await this.resolveHost(target.hostname);
        } catch (error) {
            return { ok: false, code: "dns_failed", reason: `host not found (${error instanceof Error ? error.message : String(error)})` };
        }
        const first = addresses[0] ? parseIp(addresses[0]) : null;
        if (!first) return { ok: false, code: "dns_failed", reason: "host has no usable address" };
        const host = target.hostname.includes(":") ? `[${target.hostname}]` : target.hostname;
        return {
            ok: true,
            url: `${scheme}//${host}:${port}/`,
            hostname: target.hostname,
            port,
            scheme,
            address: addresses[0]!,
            family: first.family,
            addresses,
        };
    }
}

/**
 * The own origins a capture may load besides the public web. In production only an origin the
 * operator set explicitly: with PUBLIC_API_BASE_URL unset, config falls back to
 * http://localhost:<port>, and allowing that would let a generated page reach the API on loopback,
 * around nginx (B4b review S1). Outside production the fallback is kept, for local captures.
 */
export function captureOwnOrigins(explicit: string | undefined, resolved: string, nodeEnv: string): string[] {
    if (explicit?.trim()) return [resolved];
    return nodeEnv === "production" ? [] : [resolved];
}

/** The production guard of page capture: public web, plus the API's own public origin. */
export async function defaultCaptureGuard(): Promise<HostGuard> {
    // Loaded here, not at module load: importing the capture service must not parse the environment.
    const { env } = await import("../../config");
    const origins = captureOwnOrigins(process.env.PUBLIC_API_BASE_URL, env.PUBLIC_API_BASE_URL, env.NODE_ENV);
    return new OwnOriginGuard(new UrlGuard(dnsHostResolver, PUBLIC_WEB_POLICY), dnsHostResolver, origins);
}

/** First layer, on every request of a capture page. The proxy enforces the same verdicts again. */
export async function screenCaptureRequest(
    request: HTTPRequest,
    pins: GuardPins,
    onRefused?: (host: string, reason: string) => void,
): Promise<void> {
    if (request.isInterceptResolutionHandled()) return;
    const abort = () => request.abort("blockedbyclient").catch(() => undefined);
    let target: URL;
    try {
        target = new URL(request.url());
    } catch {
        await abort();
        return;
    }
    if (target.protocol === "data:" || target.protocol === "blob:") {
        await request.continue().catch(() => undefined);
        return;
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
        await abort();
        return;
    }
    const port = target.port ? Number(target.port) : target.protocol === "https:" ? 443 : 80;
    const verdict = await pins.check(target.hostname, port, target.protocol);
    if (!verdict.ok) {
        onRefused?.(target.hostname, verdict.reason);
        await abort();
        return;
    }
    await request.continue().catch(() => undefined);
}
