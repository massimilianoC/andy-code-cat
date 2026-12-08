/**
 * The browser's egress proxy without a browser: CONNECT and plain-HTTP forwarding go only to
 * guard-validated, pinned addresses; the transfer cap cuts connections.
 */
import http from "node:http";
import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GuardPins, startGuardedEgressProxy, type EgressProxy } from "../guardedEgressProxy";
import { fixtureGuard, startFixtureServer, type FixtureServer } from "./fixtureServer";

let server: FixtureServer;

beforeAll(async () => {
    server = await startFixtureServer((req, res) => {
        if (req.url === "/big") {
            res.writeHead(200, { "content-type": "text/plain" });
            res.end(Buffer.alloc(64 * 1024, 98));
        } else {
            res.writeHead(200, { "content-type": "text/plain" });
            res.end(`hello ${req.headers.host}`);
        }
    });
});
afterAll(async () => { await server.close(); });

function viaProxy(proxy: EgressProxy, target: string): Promise<{ status: number; body: string }> {
    const proxyUrl = new URL(proxy.url);
    return new Promise((resolve, reject) => {
        const req = http.request({ host: proxyUrl.hostname, port: Number(proxyUrl.port), path: target, headers: { host: new URL(target).host }, agent: false }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }));
            res.on("error", reject);
        });
        req.on("error", reject);
        req.end();
    });
}

function connect(proxy: EgressProxy, authority: string): Promise<string> {
    const proxyUrl = new URL(proxy.url);
    return new Promise((resolve, reject) => {
        const socket = net.connect(Number(proxyUrl.port), proxyUrl.hostname, () => {
            socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
        });
        let data = "";
        socket.on("data", (chunk) => {
            data += chunk.toString();
            if (data.includes("\r\n\r\n")) { socket.destroy(); resolve(data.split("\r\n")[0]!); }
        });
        socket.on("error", reject);
        socket.on("close", () => resolve(data.split("\r\n")[0] ?? ""));
    });
}

describe("guarded egress proxy", () => {
    it("forwards plain HTTP to the pinned address of a name only the guard's resolver knows, keeping Host", async () => {
        const proxy = await startGuardedEgressProxy({ pins: new GuardPins(fixtureGuard()), maxTransferBytes: 1024 * 1024 });
        try {
            const response = await viaProxy(proxy, `${server.origin}/hello`);
            expect(response).toEqual({ status: 200, body: `hello fixture.test:${server.port}` });
            expect(proxy.stats.transferBytes).toBeGreaterThan(0);
        } finally {
            await proxy.close();
        }
    });

    it("refuses private destinations for HTTP and CONNECT, and records them", async () => {
        const proxy = await startGuardedEgressProxy({ pins: new GuardPins(fixtureGuard()), maxTransferBytes: 1024 * 1024 });
        try {
            expect((await viaProxy(proxy, "http://internal.test/admin")).status).toBe(403);
            expect(await connect(proxy, "internal.test:443")).toBe("HTTP/1.1 403 Forbidden");
            expect(await connect(proxy, "metadata.test:443")).toBe("HTTP/1.1 403 Forbidden");
            expect(await connect(proxy, "garbage")).toBe("HTTP/1.1 403 Forbidden");
            expect(proxy.stats.refused.map((r) => r.host)).toEqual(["internal.test", "metadata.test"]);
        } finally {
            await proxy.close();
        }
    });

    it("tunnels CONNECT to an allowed destination", async () => {
        const proxy = await startGuardedEgressProxy({ pins: new GuardPins(fixtureGuard()), maxTransferBytes: 1024 * 1024 });
        try {
            expect(await connect(proxy, `fixture.test:${server.port}`)).toBe("HTTP/1.1 200 Connection Established");
        } finally {
            await proxy.close();
        }
    });

    it("a browser that resets a tunnel while its name is checked does not throw out of the process", async () => {
        const pins = new GuardPins(fixtureGuard());
        const check = pins.check.bind(pins);
        pins.check = async (...args: Parameters<GuardPins["check"]>) => {
            await new Promise((resolve) => setTimeout(resolve, 150));
            return check(...args);
        };
        const proxy = await startGuardedEgressProxy({ pins, maxTransferBytes: 1024 * 1024 });
        const uncaught: unknown[] = [];
        const onUncaught = (error: unknown) => { uncaught.push(error); };
        process.on("uncaughtException", onUncaught);
        try {
            const proxyUrl = new URL(proxy.url);
            await new Promise<void>((resolve) => {
                const socket = net.connect(Number(proxyUrl.port), proxyUrl.hostname, () => {
                    socket.write(`CONNECT fixture.test:${server.port} HTTP/1.1\r\nHost: fixture.test\r\n\r\n`);
                    setTimeout(() => { socket.resetAndDestroy(); resolve(); }, 30);
                });
                socket.on("error", () => undefined);
            });
            await new Promise((resolve) => setTimeout(resolve, 400));
            expect(uncaught).toEqual([]);
        } finally {
            process.off("uncaughtException", onUncaught);
            await proxy.close();
        }
    });

    it("cuts the transfer past the cap and refuses new requests", async () => {
        const proxy = await startGuardedEgressProxy({ pins: new GuardPins(fixtureGuard()), maxTransferBytes: 16 * 1024 });
        try {
            await viaProxy(proxy, `${server.origin}/big`).catch(() => undefined);
            expect(proxy.stats.transferCapReached).toBe(true);
            expect((await viaProxy(proxy, `${server.origin}/hello`)).status).toBe(403);
        } finally {
            await proxy.close();
        }
    });
});
