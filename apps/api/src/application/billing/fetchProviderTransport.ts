/**
 * The only `fetch` to paid providers (C0). Every other module reaches a paid provider through the
 * provider gateway, which sends through this transport.
 *
 * `globalThis.fetch` is read at call time, not captured at import, so tests that stub the global
 * fetch keep working.
 */

import type { ProviderTransport } from "../../domain/billing/ports/ProviderTransport";

export const fetchProviderTransport: ProviderTransport = {
    send(request) {
        return globalThis.fetch(request.endpoint, {
            method: "POST",
            headers: request.headers,
            body: request.body,
            signal: request.signal,
        });
    },
};
