/**
 * One listening server for a whole test that sends many requests in a row.
 *
 * `request(app)` starts and closes a server on a fresh ephemeral port for every request. Under the
 * load of the full suite a port comes back while the keep-alive agent still holds a socket to its
 * previous owner, and the request fails with "socket hang up". Rate-limit tests send 60–120
 * requests each, so they hit it; they use `request(server)` on one server instead.
 */
import { createServer, type Server } from "node:http";
import type { RequestListener } from "node:http";

export async function withServer<T>(app: RequestListener, run: (server: Server) => Promise<T>): Promise<T> {
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
        return await run(server);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
}
