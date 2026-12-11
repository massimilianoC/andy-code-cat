/**
 * Vitest setup (apps/api/vitest.config.ts `setupFiles`): supertest's `request(app)` listens on
 * 127.0.0.1, not on the wildcard.
 *
 * Why: supertest calls `app.listen(0)`, which binds the dual-stack wildcard `::`, and then connects
 * to `127.0.0.1:<port>`. The fixture servers of other test files (web reference, browser runtime,
 * `withServer`, MongoMemoryServer's mongod) bind 127.0.0.1. On macOS a wildcard IPv6 socket and an
 * IPv4 loopback socket can hold the same port at once, and a connection to 127.0.0.1 goes to the
 * loopback one: a request of one test file reached another file's server, in another worker, and
 * came back an unexplained 404 (kioskOwnerHub, siteData, formsCapture, siteSeo and vibecoreRoutes
 * failed this way, about one full run in two). Two sockets on 127.0.0.1 can never share a port, so
 * a supertest server on 127.0.0.1 can no longer land on a port another server holds.
 *
 * Binding a named host is asynchronous in Node (an address lookup), while supertest reads the port
 * as it builds the request: the server is started here, and the URL is set when the request is
 * sent, once it listens. Dependency-free apart from supertest, like providerGatewaySetup.
 */
import { createRequire } from "node:module";
import type { Server } from "node:net";
import { Server as TlsServer } from "node:tls";

const LOOPBACK = "127.0.0.1";
const PATCHED = Symbol.for("andy.test.supertestLoopback");

interface SupertestTest {
    url: string;
    _server?: Server;
    _loopback?: { protocol: string; path: string };
    serverAddress(app: Server, path: string): string;
    end(fn?: (error: unknown, response?: unknown) => void): unknown;
}

/** The URL a request to `path` takes once `server` listens on the loopback address. */
export function loopbackUrl(protocol: string, server: Server, path: string): string {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server is not listening on a TCP port");
    return `${protocol}://${LOOPBACK}:${address.port}${path}`;
}

// supertest's own module (CommonJS, shared with the test file in this worker): `module.exports = Test`.
const load = createRequire(__filename);
const Test = load("supertest/lib/test.js") as { prototype: SupertestTest & { [PATCHED]?: boolean } };

if (!Test.prototype[PATCHED]) {
    const serverAddress = Test.prototype.serverAddress;
    const end = Test.prototype.end;

    Test.prototype.serverAddress = function loopbackServerAddress(this: SupertestTest, app: Server, path: string): string {
        if (app.address()) return serverAddress.call(this, app, path);
        const protocol = app instanceof TlsServer ? "https" : "http";
        this._server = app.listen(0, LOOPBACK);
        this._loopback = { protocol, path };
        // Replaced in `end`, when the server listens: nothing is sent to this address.
        return `${protocol}://${LOOPBACK}:0${path}`;
    };

    Test.prototype.end = function loopbackEnd(this: SupertestTest, fn?: (error: unknown, response?: unknown) => void): unknown {
        const pending = this._loopback;
        const server = this._server;
        if (!pending || !server) return end.call(this, fn);
        this._loopback = undefined;
        const send = () => {
            server.off("error", fail);
            this.url = loopbackUrl(pending.protocol, server, pending.path);
            end.call(this, fn);
        };
        const fail = (error: unknown) => {
            server.off("listening", send);
            fn?.(error);
        };
        if (server.listening) send();
        else {
            server.once("listening", send);
            server.once("error", fail);
        }
        return this;
    };
    Test.prototype[PATCHED] = true;
}
