/**
 * Test-only helpers for the web-reference infra tests: a local HTTP fixture server and the network
 * policy that lets the guard reach it.
 *
 * TEST ONLY. LOOPBACK_FIXTURE_POLICY exists in this __tests__ folder and nowhere in production code:
 * the composition root (composeReadWebReference) always builds the guard with PUBLIC_WEB_POLICY.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { isLoopback, type IpAddress } from "../../../domain/webReference/ipAddress";
import { UrlGuard, type HostResolver, type NetworkPolicy } from "../../../domain/webReference/urlGuard";

/** Any port, loopback addresses only: the fixture server and nothing else. */
export const LOOPBACK_FIXTURE_POLICY: NetworkPolicy = Object.freeze({
    name: "test-only-loopback-fixture",
    allowsPort: () => true,
    refuseAddress: (address: IpAddress) => (isLoopback(address) ? null : "test policy: only the loopback fixture server"),
});

/**
 * Names only this resolver knows: a successful fetch of "fixture.test" proves the connection used the
 * pinned address (the system resolver cannot resolve it). "internal.test" stands for a private host.
 */
export const fixtureResolver: HostResolver = async (hostname) => {
    const table: Record<string, string[]> = {
        "fixture.test": ["127.0.0.1"],
        "assets.fixture.test": ["127.0.0.1"],
        "internal.test": ["10.0.0.5"],
        "socket.internal.test": ["10.0.0.6"],
        "metadata.test": ["169.254.169.254"],
    };
    const answer = table[hostname];
    if (!answer) throw new Error(`ENOTFOUND ${hostname}`);
    return answer;
};

export function fixtureGuard(): UrlGuard {
    return new UrlGuard(fixtureResolver, LOOPBACK_FIXTURE_POLICY);
}

export interface FixtureServer {
    port: number;
    /** e.g. http://fixture.test:PORT */
    origin: string;
    /** Every request; WebSocket handshakes are recorded with `upgrade: true` (and refused). */
    requests: Array<{ url: string; headers: http.IncomingHttpHeaders; upgrade?: boolean }>;
    close(): Promise<void>;
}

export async function startFixtureServer(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<FixtureServer> {
    const requests: FixtureServer["requests"] = [];
    const server = http.createServer((req, res) => {
        requests.push({ url: req.url ?? "", headers: req.headers });
        handler(req, res);
    });
    server.on("upgrade", (req, socket) => {
        requests.push({ url: req.url ?? "", headers: req.headers, upgrade: true });
        socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const { port } = server.address() as AddressInfo;
    return {
        port,
        origin: `http://fixture.test:${port}`,
        requests,
        close: () => new Promise<void>((resolve) => {
            server.closeAllConnections();
            server.close(() => resolve());
        }),
    };
}
