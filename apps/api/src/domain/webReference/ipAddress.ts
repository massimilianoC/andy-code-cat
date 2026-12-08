/**
 * IP address parsing and classification for the web-reference URL guard (docs/specs/WEB_REFERENCE_MODULE.md §3).
 *
 * Pure: no Node imports, so the domain stays free of infrastructure. Parsing is strict on purpose: an
 * input that does not parse is "not an IP literal" and is then treated as a host name, which must
 * resolve through DNS and pass the same check.
 *
 * The public-internet rule is an allow-list where possible:
 * - IPv4: everything except the special-purpose ranges listed in BLOCKED_IPV4 (RFC 6890 and friends);
 * - IPv6: only global unicast 2000::/3, minus its special blocks; IPv4-mapped (::ffff:a.b.c.d) and
 *   NAT64 (64:ff9b::a.b.c.d) addresses are checked as the IPv4 they carry.
 */

export interface Ipv4Address { family: 4; bytes: readonly number[] /* 4 */ }
export interface Ipv6Address { family: 6; bytes: readonly number[] /* 16 */ }
export type IpAddress = Ipv4Address | Ipv6Address;

/** Strict dotted quad: four decimal parts 0–255, no leading zeros (WHATWG URL already normalises 0x7f.1 and friends). */
export function parseIpv4(text: string): Ipv4Address | null {
    const parts = text.split(".");
    if (parts.length !== 4) return null;
    const bytes: number[] = [];
    for (const part of parts) {
        if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
        const value = Number(part);
        if (value > 255) return null;
        bytes.push(value);
    }
    return { family: 4, bytes };
}

/**
 * IPv6 in any textual form (compressed "::", embedded dotted IPv4 tail). A zone id ("%eth0") is refused:
 * it only exists on link-local addresses, which are never allowed anyway.
 */
export function parseIpv6(input: string): Ipv6Address | null {
    let text = input;
    if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
    if (!text.includes(":") || text.includes("%")) return null;

    // An embedded IPv4 tail ("::ffff:127.0.0.1") is rewritten as two hex groups ("::ffff:7f00:1").
    const lastColon = text.lastIndexOf(":");
    const maybeV4 = text.slice(lastColon + 1);
    if (maybeV4.includes(".")) {
        const v4 = parseIpv4(maybeV4);
        if (!v4) return null;
        const high = ((v4.bytes[0]! << 8) | v4.bytes[1]!).toString(16);
        const low = ((v4.bytes[2]! << 8) | v4.bytes[3]!).toString(16);
        text = `${text.slice(0, lastColon + 1)}${high}:${low}`;
    }

    const halves = text.split("::");
    if (halves.length > 2) return null;
    const parseGroups = (part: string): number[] | null => {
        if (part === "") return [];
        const groups: number[] = [];
        for (const group of part.split(":")) {
            if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
            groups.push(parseInt(group, 16));
        }
        return groups;
    };
    const head = parseGroups(halves[0]!);
    const rest = halves.length === 2 ? parseGroups(halves[1]!) : [];
    if (!head || !rest) return null;

    let hextets: number[];
    if (halves.length === 2) {
        const missing = 8 - head.length - rest.length;
        if (missing < 1) return null;
        hextets = [...head, ...new Array<number>(missing).fill(0), ...rest];
    } else {
        hextets = head;
    }
    if (hextets.length !== 8) return null;

    const bytes: number[] = [];
    for (const hextet of hextets) bytes.push(hextet >> 8, hextet & 0xff);
    return { family: 6, bytes };
}

export function parseIp(text: string): IpAddress | null {
    return parseIpv4(text) ?? parseIpv6(text);
}

export function formatIp(address: IpAddress): string {
    if (address.family === 4) return address.bytes.join(".");
    const hextets: string[] = [];
    for (let i = 0; i < 16; i += 2) hextets.push(((address.bytes[i]! << 8) | address.bytes[i + 1]!).toString(16));
    return hextets.join(":");
}

/** True when the first `prefix` bits of `bytes` equal those of `network`. */
function inPrefix(bytes: readonly number[], network: readonly number[], prefix: number): boolean {
    for (let bit = 0; bit < prefix; bit++) {
        const byte = bit >> 3;
        const mask = 0x80 >> (bit & 7);
        if (((bytes[byte] ?? 0) & mask) !== ((network[byte] ?? 0) & mask)) return false;
    }
    return true;
}

/** IPv4 ranges that are never the public internet. */
const BLOCKED_IPV4: ReadonlyArray<{ network: number[]; prefix: number; label: string }> = [
    { network: [0, 0, 0, 0], prefix: 8, label: "this network (0.0.0.0/8)" },
    { network: [10, 0, 0, 0], prefix: 8, label: "private (10/8)" },
    { network: [100, 64, 0, 0], prefix: 10, label: "carrier-grade NAT (100.64/10)" },
    { network: [127, 0, 0, 0], prefix: 8, label: "loopback (127/8)" },
    { network: [169, 254, 0, 0], prefix: 16, label: "link-local / cloud metadata (169.254/16)" },
    { network: [172, 16, 0, 0], prefix: 12, label: "private (172.16/12)" },
    { network: [192, 0, 0, 0], prefix: 24, label: "IETF protocol assignments (192.0.0/24)" },
    { network: [192, 0, 2, 0], prefix: 24, label: "documentation (192.0.2/24)" },
    { network: [192, 88, 99, 0], prefix: 24, label: "6to4 relay (192.88.99/24)" },
    { network: [192, 168, 0, 0], prefix: 16, label: "private (192.168/16)" },
    { network: [198, 18, 0, 0], prefix: 15, label: "benchmarking (198.18/15)" },
    { network: [198, 51, 100, 0], prefix: 24, label: "documentation (198.51.100/24)" },
    { network: [203, 0, 113, 0], prefix: 24, label: "documentation (203.0.113/24)" },
    { network: [224, 0, 0, 0], prefix: 4, label: "multicast (224/4)" },
    { network: [240, 0, 0, 0], prefix: 4, label: "reserved / broadcast (240/4)" },
];

/** Special blocks inside 2000::/3 that are not ordinary public hosts. */
const BLOCKED_IPV6_GLOBAL: ReadonlyArray<{ network: number[]; prefix: number; label: string }> = [
    { network: [0x20, 0x01, 0x00, 0x00], prefix: 23, label: "IETF protocol assignments incl. Teredo (2001::/23)" },
    { network: [0x20, 0x01, 0x0d, 0xb8], prefix: 32, label: "documentation (2001:db8::/32)" },
    { network: [0x20, 0x02], prefix: 16, label: "6to4 (2002::/16)" },
];

const IPV4_MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff];
const NAT64_PREFIX = [0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0];

/**
 * Why an address is not on the public internet, or null when it is.
 * IPv4-mapped and NAT64 IPv6 addresses are judged by the IPv4 address they embed.
 */
export function nonPublicReason(address: IpAddress): string | null {
    if (address.family === 4) {
        const hit = BLOCKED_IPV4.find((range) => inPrefix(address.bytes, range.network, range.prefix));
        return hit ? hit.label : null;
    }
    const bytes = address.bytes;
    if (inPrefix(bytes, IPV4_MAPPED_PREFIX, 96) || inPrefix(bytes, NAT64_PREFIX, 96)) {
        const embedded: Ipv4Address = { family: 4, bytes: bytes.slice(12) };
        const reason = nonPublicReason(embedded);
        return reason ? `IPv6 carrying ${formatIp(embedded)}: ${reason}` : null;
    }
    // Allow-list: only global unicast 2000::/3. This refuses ::, ::1, fc00::/7 (ULA), fe80::/10
    // (link-local), fec0::/10, ff00::/8 (multicast), ::/96 IPv4-compatible, 64:ff9b:1::/48 …
    if ((bytes[0]! & 0xe0) !== 0x20) return "not IPv6 global unicast (outside 2000::/3)";
    const hit = BLOCKED_IPV6_GLOBAL.find((range) => inPrefix(bytes, range.network, range.prefix));
    return hit ? hit.label : null;
}

export function isLoopback(address: IpAddress): boolean {
    if (address.family === 4) return address.bytes[0] === 127;
    if (inPrefix(address.bytes, IPV4_MAPPED_PREFIX, 96)) return address.bytes[12] === 127;
    return address.bytes.every((byte, index) => byte === (index === 15 ? 1 : 0));
}
