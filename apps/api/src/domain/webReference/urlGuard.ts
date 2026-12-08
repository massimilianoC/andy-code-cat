/**
 * The URL guard of the web-reference module (docs/specs/WEB_REFERENCE_MODULE.md §3, STYLE_FROM_URL.md §4).
 *
 * Every network destination the module touches — the pasted URL, each redirect hop, each request of the
 * headless browser — goes through `UrlGuard`. A verdict carries the one address that was validated: the
 * caller must connect to that address and nothing else (pinning; prevents DNS rebinding).
 *
 * Fixed rules, the same for every policy:
 * - scheme http or https; no user name or password; at most MAX_URL_LENGTH characters;
 * - host names: at least one dot, not a local-only suffix (localhost, .local, .internal, …);
 * - every A/AAAA record must be allowed: one bad record refuses the host (no "pick the good one").
 *
 * The network policy (ports and addresses) is a constructor argument. Production code uses
 * PUBLIC_WEB_POLICY only: the composition root passes no other, no environment variable or request
 * field selects one. Tests that serve fixture pages on 127.0.0.1 define their own policy inside the
 * test file; no permissive policy is exported from production code.
 */
import { formatIp, nonPublicReason, parseIp, type IpAddress } from "./ipAddress";

export const MAX_URL_LENGTH = 2048;

/** Resolves a host name to ALL its addresses (A and AAAA). Injected: tests never touch DNS. */
export type HostResolver = (hostname: string) => Promise<string[]>;

export interface NetworkPolicy {
    readonly name: string;
    /** `scheme` is "http:" or "https:". */
    allowsPort(port: number, scheme: string): boolean;
    /** Null when the address is allowed, otherwise the reason it is not. */
    refuseAddress(address: IpAddress): string | null;
}

/** The only policy production code uses: default ports, public internet addresses only. */
export const PUBLIC_WEB_POLICY: NetworkPolicy = Object.freeze({
    name: "public-web",
    allowsPort: (port: number, scheme: string) =>
        (scheme === "https:" && port === 443) || (scheme === "http:" && port === 80),
    refuseAddress: nonPublicReason,
});

/** Names that only make sense inside a private network. */
const LOCAL_ONLY_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan", ".intranet", ".corp"];

export type GuardRefusalCode =
    | "invalid_url"
    | "scheme"
    | "credentials"
    | "too_long"
    | "port"
    | "local_name"
    | "non_public_address"
    | "dns_failed";

export type GuardVerdict =
    | {
        ok: true;
        /** The normalised URL (fragment removed). */
        url: string;
        hostname: string;
        port: number;
        scheme: "http:" | "https:";
        /** The validated address to connect to (pinned). */
        address: string;
        family: 4 | 6;
        /** Every address the name resolved to, all validated. */
        addresses: string[];
    }
    | { ok: false; code: GuardRefusalCode; reason: string };

function refuse(code: GuardRefusalCode, reason: string): GuardVerdict {
    return { ok: false, code, reason };
}

export class UrlGuard {
    constructor(
        private readonly resolveHost: HostResolver,
        readonly policy: NetworkPolicy = PUBLIC_WEB_POLICY,
    ) { }

    async check(rawUrl: string): Promise<GuardVerdict> {
        if (typeof rawUrl !== "string" || rawUrl.length === 0) return refuse("invalid_url", "empty URL");
        if (rawUrl.length > MAX_URL_LENGTH) return refuse("too_long", `URL longer than ${MAX_URL_LENGTH} characters`);

        let url: URL;
        try {
            url = new URL(rawUrl.trim());
        } catch {
            return refuse("invalid_url", "not a valid URL");
        }
        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return refuse("scheme", `scheme ${url.protocol} is not allowed (http or https only)`);
        }
        if (url.username || url.password) return refuse("credentials", "credentials in the URL are not allowed");

        const scheme = url.protocol;
        const port = url.port ? Number(url.port) : scheme === "https:" ? 443 : 80;
        if (!this.policy.allowsPort(port, scheme)) return refuse("port", `port ${port} is not allowed`);

        url.hash = "";
        // WHATWG URL already turned numeric host forms (0x7f.1, 2130706433) into dotted quads.
        const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
        const literal = parseIp(hostname);

        let addresses: string[];
        if (literal) {
            addresses = [hostname.replace(/^\[|\]$/g, "")];
        } else {
            if (!hostname.includes(".")) return refuse("local_name", `"${hostname}" is not a public host name`);
            if (hostname === "localhost" || LOCAL_ONLY_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
                return refuse("local_name", `"${hostname}" is a local-only name`);
            }
            try {
                addresses = await this.resolveHost(hostname);
            } catch (error) {
                return refuse("dns_failed", `host not found (${error instanceof Error ? error.message : String(error)})`);
            }
            if (addresses.length === 0) return refuse("dns_failed", "host has no address");
        }

        // Every record is checked: a name that resolves to one public and one private address is refused.
        const parsed: IpAddress[] = [];
        for (const text of addresses) {
            const address = parseIp(text);
            if (!address) return refuse("non_public_address", `resolver returned an unparseable address "${text}"`);
            const reason = this.policy.refuseAddress(address);
            if (reason) return refuse("non_public_address", `${hostname} → ${formatIp(address)}: ${reason}`);
            parsed.push(address);
        }

        const pinned = parsed[0]!;
        return {
            ok: true,
            url: url.toString(),
            hostname,
            port,
            scheme,
            address: addresses[0]!,
            family: pinned.family,
            addresses,
        };
    }

    /** The same check for a bare host and port (a proxy CONNECT): judged as an https:// URL. */
    checkHost(hostname: string, port: number, scheme: "http:" | "https:" = "https:"): Promise<GuardVerdict> {
        const host = hostname.includes(":") && !hostname.startsWith("[") ? `[${hostname}]` : hostname;
        return this.check(`${scheme}//${host}:${port}/`);
    }
}
