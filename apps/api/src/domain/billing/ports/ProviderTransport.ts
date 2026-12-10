/**
 * The one way a request reaches a paid provider (C0 "Ledger completeness").
 *
 * The provider gateway sends every paid call through this port, so the attempt is on the ledger
 * whatever happens on the wire. The response is the subset of the Fetch API `Response` the gateway
 * reads: the status, the body as text, and the body as a byte stream for SSE.
 */

export interface ProviderTransportRequest {
    endpoint: string;
    headers: Record<string, string>;
    /** The serialized JSON body. */
    body: string;
    signal?: AbortSignal;
}

export interface ProviderTransportResponse {
    status: number;
    ok: boolean;
    body: ReadableStream<Uint8Array> | null;
    text(): Promise<string>;
}

export interface ProviderTransport {
    /** POSTs the request. Rejects with the transport's own error (network failure, abort). */
    send(request: ProviderTransportRequest): Promise<ProviderTransportResponse>;
}
