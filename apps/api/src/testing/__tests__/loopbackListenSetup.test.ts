/** supertest's server listens on 127.0.0.1 (loopbackListenSetup.ts, the e2e 404 flake). */
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { describe, expect, it } from "vitest";

function closeAll(...servers: http.Server[]) {
    return Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
}

describe("supertest under the setup file", () => {
    it("reaches its own app over 127.0.0.1, headers, query and body intact", async () => {
        let seen: { url?: string; host?: string; body?: string; local?: string } = {};
        const app = http.createServer((req, res) => {
            let body = "";
            req.on("data", (chunk) => { body += chunk; });
            req.on("end", () => {
                const listening = (req.socket as unknown as { server: http.Server }).server.address() as AddressInfo;
                seen = { url: req.url, host: req.headers["x-test"] as string, body, local: listening.address };
                res.setHeader("content-type", "application/json");
                res.end(JSON.stringify({ ok: true }));
            });
        });
        const res = await request(app).post("/path").query({ a: 1 }).set("x-test", "yes").send({ hello: "world" });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ok: true });
        expect(seen).toMatchObject({ url: "/path?a=1", host: "yes", body: JSON.stringify({ hello: "world" }) });
        // The server itself listens on 127.0.0.1, never on the wildcard `::`.
        expect(seen.local).toBe("127.0.0.1");
    });

    it("works with .expect and with a callback end", async () => {
        const app = http.createServer((_req, res) => { res.statusCode = 204; res.end(); });
        await request(app).get("/").expect(204);
        await new Promise<void>((resolve, reject) => request(app).get("/").end((error, res) => (error ? reject(error) : (expect(res.status).toBe(204), resolve()))));
    });

    it("never lands on a port another loopback server holds: a wildcard listen there was the 404 flake", async () => {
        const held = http.createServer((_req, res) => { res.statusCode = 404; res.end("someone else"); });
        await new Promise<void>((resolve) => held.listen(0, "127.0.0.1", resolve));
        const port = (held.address() as AddressInfo).port;
        // What supertest did before: a wildcard listen. On macOS it may take the held port (the bug).
        const wildcard = http.createServer(() => undefined);
        const wildcardOutcome = await new Promise<string>((resolve) => {
            wildcard.once("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? "error"));
            wildcard.listen({ port }, () => resolve("bound"));
        });
        // What it does now: 127.0.0.1, which the kernel refuses on a held port.
        const loopback = http.createServer(() => undefined);
        const loopbackOutcome = await new Promise<string>((resolve) => {
            loopback.once("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? "error"));
            loopback.listen(port, "127.0.0.1", () => resolve("bound"));
        });
        expect(loopbackOutcome).toBe("EADDRINUSE");
        if (process.platform === "darwin") expect(wildcardOutcome).toBe("bound");
        await closeAll(...[held, wildcard, loopback].filter((server) => server.listening));
    });
});
