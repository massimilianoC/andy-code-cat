/**
 * The production HostResolver of the URL guard: every address the system resolver returns for a
 * name (A and AAAA, /etc/hosts included — what a client would actually connect to), with a timeout.
 */
import { promises as dns } from "node:dns";
import type { HostResolver } from "../../domain/webReference/urlGuard";

const RESOLVE_TIMEOUT_MS = 5_000;

export const dnsHostResolver: HostResolver = async (hostname) => {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS timeout")), RESOLVE_TIMEOUT_MS);
    });
    try {
        const records = await Promise.race([dns.lookup(hostname, { all: true, verbatim: true }), timeout]);
        return records.map((record) => record.address);
    } finally {
        clearTimeout(timer);
    }
};
