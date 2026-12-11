/**
 * A per-capture egress proxy for the headless browser (docs/specs/WEB_REFERENCE_MODULE.md §3).
 *
 * Request interception in Puppeteer checks a URL, but Chrome then resolves the name by itself: a
 * hostile DNS server could answer the guard with a public address and Chrome with 127.0.0.1 (DNS
 * rebinding). So every connection of the browser goes through this proxy, on 127.0.0.1 with a random
 * port, which:
 * - checks the destination with the URL guard and connects ONLY to the address it validated (one
 *   resolution per host and port per capture, shared with the interception layer: `GuardPins`);
 * - tunnels HTTPS (CONNECT) end to end, so TLS and certificates are Chrome's own;
 * - forwards plain HTTP (absolute-form requests);
 * - counts the bytes coming back and cuts every connection past `maxTransferBytes`.
 * Chrome is launched with `--proxy-bypass-list=<-loopback>`, so nothing — not even 127.0.0.1 — skips it.
 */
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import type { GuardVerdict, UrlGuard } from "../../domain/webReference/urlGuard";

/** What the pins need from a guard: a verdict for a bare host and port. */
export type HostGuard = Pick<UrlGuard, "checkHost">;

/** One guard verdict per host:port for the lifetime of a capture: both layers use the same address. */
export class GuardPins {
    private readonly verdicts = new Map<string, Promise<GuardVerdict>>();
    constructor(private readonly guard: HostGuard) { }

    check(hostname: string, port: number, scheme: "http:" | "https:"): Promise<GuardVerdict> {
        const key = `${scheme}//${hostname.toLowerCase()}:${port}`;
        let verdict = this.verdicts.get(key);
        if (!verdict) {
            verdict = this.guard.checkHost(hostname, port, scheme);
            this.verdicts.set(key, verdict);
        }
        return verdict;
    }
}

/**
 * Chrome flags that send every connection through the guarded proxy at `proxyUrl`: no bypass (not even
 * loopback), no name resolution of Chrome's own (only the proxy resolves, through the guard), and no
 * WebRTC UDP outside the proxy. Shared by every headless capture that loads untrusted pages.
 */
export function proxiedBrowserArgs(proxyUrl: string): string[] {
    return [
        `--proxy-server=${proxyUrl}`,
        "--proxy-bypass-list=<-loopback>",
        "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    ];
}

export interface EgressProxyStats {
    transferBytes: number;
    transferCapReached: boolean;
    refused: Array<{ host: string; reason: string }>;
}

export interface EgressProxy {
    /** e.g. "http://127.0.0.1:53211" */
    url: string;
    stats: EgressProxyStats;
    close(): Promise<void>;
}

const CONNECT_TIMEOUT_MS = 10_000;
const HOP_BY_HOP = new Set(["proxy-connection", "proxy-authorization", "connection", "keep-alive", "te", "trailer", "upgrade"]);

/** "host:port" or "[v6]:port" → parts; null when malformed. */
function parseAuthority(authority: string): { hostname: string; port: number } | null {
    const match = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(authority);
    if (!match) return null;
    const port = Number(match[2]);
    if (port < 1 || port > 65_535) return null;
    return { hostname: match[1]!.replace(/^\[|\]$/g, ""), port };
}

export async function startGuardedEgressProxy(options: { pins: GuardPins; maxTransferBytes: number }): Promise<EgressProxy> {
    const { pins, maxTransferBytes } = options;
    const stats: EgressProxyStats = { transferBytes: 0, transferCapReached: false, refused: [] };
    const sockets = new Set<net.Socket>();

    const track = (socket: net.Socket) => {
        sockets.add(socket);
        socket.once("close", () => sockets.delete(socket));
        return socket;
    };
    const destroyAll = () => { for (const socket of sockets) socket.destroy(); };
    const refuse = (host: string, reason: string) => {
        if (stats.refused.length < 10 && !stats.refused.some((r) => r.host === host)) stats.refused.push({ host, reason });
    };
    /** Counts upstream bytes; past the cap every connection is cut and new ones are refused. */
    const count = (bytes: number) => {
        stats.transferBytes += bytes;
        if (stats.transferBytes > maxTransferBytes && !stats.transferCapReached) {
            stats.transferCapReached = true;
            destroyAll();
        }
    };

    const server = http.createServer((req, res) => {
        void (async () => {
            // Plain HTTP arrives in absolute form: "GET http://host/path HTTP/1.1".
            let target: URL;
            try {
                target = new URL(req.url ?? "");
            } catch {
                res.writeHead(400).end();
                return;
            }
            if (target.protocol !== "http:" || stats.transferCapReached) {
                res.writeHead(403).end();
                return;
            }
            const port = target.port ? Number(target.port) : 80;
            const verdict = await pins.check(target.hostname, port, "http:");
            if (!verdict.ok) {
                refuse(target.hostname, verdict.reason);
                res.writeHead(403).end();
                return;
            }
            const headers: http.OutgoingHttpHeaders = {};
            for (const [name, value] of Object.entries(req.headers)) {
                if (!HOP_BY_HOP.has(name.toLowerCase())) headers[name] = value;
            }
            const upstream = http.request({
                host: verdict.address, // pinned: never the name
                family: verdict.family,
                port,
                method: req.method,
                path: `${target.pathname}${target.search}`,
                headers, // keeps the browser's Host header
                timeout: CONNECT_TIMEOUT_MS,
                agent: false, // no pooled socket outlives the capture
            });
            upstream.on("socket", (socket) => track(socket));
            upstream.on("response", (upstreamRes) => {
                const responseHeaders = { ...upstreamRes.headers };
                for (const name of HOP_BY_HOP) delete responseHeaders[name];
                res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders);
                upstreamRes.on("data", (chunk: Buffer) => count(chunk.length));
                upstreamRes.on("error", () => res.destroy());
                upstreamRes.pipe(res);
            });
            upstream.on("timeout", () => upstream.destroy());
            upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
            req.on("error", () => upstream.destroy());
            res.on("error", () => upstream.destroy());
            req.pipe(upstream);
        })().catch(() => { if (!res.headersSent) res.writeHead(502); res.end(); });
    });

    server.on("connection", (socket: net.Socket) => track(socket));
    server.on("clientError", (_error, socket) => socket.destroy());

    // HTTPS (and anything else Chrome tunnels): "CONNECT host:443".
    server.on("connect", (req: http.IncomingMessage, client: net.Socket, head: Buffer) => {
        // The tunnel's socket leaves the HTTP server's care here: without a listener, a browser that
        // drops it while the name is checked would throw ECONNRESET out of the process.
        let upstreamSocket: net.Socket | undefined;
        client.on("error", () => upstreamSocket?.destroy());
        void (async () => {
            const authority = parseAuthority(req.url ?? "");
            if (!authority || stats.transferCapReached) {
                client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
                return;
            }
            const verdict = await pins.check(authority.hostname, authority.port, "https:");
            if (!verdict.ok) {
                refuse(authority.hostname, verdict.reason);
                client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
                return;
            }
            if (client.destroyed) return;
            const upstream = track(net.connect({ host: verdict.address, port: authority.port, family: verdict.family }));
            upstreamSocket = upstream;
            upstream.setTimeout(CONNECT_TIMEOUT_MS, () => upstream.destroy());
            upstream.once("connect", () => {
                upstream.setTimeout(0);
                client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
                if (head.length) upstream.write(head);
                upstream.on("data", (chunk: Buffer) => count(chunk.length));
                upstream.pipe(client);
                client.pipe(upstream);
            });
            upstream.on("error", () => client.destroy());
            client.on("close", () => upstream.destroy());
        })().catch(() => client.destroy());
    });

    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve());
    });
    const { port } = server.address() as AddressInfo;

    return {
        url: `http://127.0.0.1:${port}`,
        stats,
        close: () => new Promise<void>((resolve) => {
            destroyAll();
            server.close(() => resolve());
        }),
    };
}
