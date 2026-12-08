/**
 * URL guard with hostile inputs (docs/specs/WEB_REFERENCE_MODULE.md §3). The resolver is injected:
 * no test touches DNS or the network.
 */
import { describe, expect, it } from "vitest";
import { nonPublicReason, parseIp, parseIpv6, formatIp } from "../ipAddress";
import { PUBLIC_WEB_POLICY, UrlGuard, type HostResolver } from "../urlGuard";

function resolverFrom(table: Record<string, string[]>): HostResolver {
    return async (hostname) => {
        const answer = table[hostname];
        if (!answer) throw new Error("ENOTFOUND");
        return answer;
    };
}

const PUBLIC_V4 = "93.184.216.34";
const PUBLIC_V6 = "2606:2800:220:1:248:1893:25c8:1946";

describe("IP parsing and classification", () => {
    it.each([
        ["127.0.0.1"], ["10.1.2.3"], ["172.16.0.1"], ["172.31.255.255"], ["192.168.0.1"], ["169.254.169.254"],
        ["100.64.0.1"], ["100.127.255.255"], ["0.0.0.0"], ["0.1.2.3"], ["224.0.0.1"], ["239.255.255.250"],
        ["255.255.255.255"], ["240.0.0.1"], ["192.0.2.10"], ["198.18.0.1"], ["198.51.100.7"], ["203.0.113.9"],
        ["::"], ["::1"], ["fc00::1"], ["fd12:3456::1"], ["fe80::1"], ["febf::1"], ["fec0::1"], ["ff02::1"],
        ["::ffff:127.0.0.1"], ["::ffff:7f00:1"], ["::ffff:10.0.0.1"], ["::ffff:169.254.169.254"], ["64:ff9b::a00:1"],
        ["::127.0.0.1"], ["2001:db8::1"], ["2001::1"], ["2002:7f00:1::1"], ["100::1"],
    ])("%s is not public", (text) => {
        const address = parseIp(text);
        expect(address).not.toBeNull();
        expect(nonPublicReason(address!)).not.toBeNull();
    });

    it.each([[PUBLIC_V4], ["8.8.8.8"], ["1.1.1.1"], ["172.32.0.1"], ["100.128.0.1"], [PUBLIC_V6], ["2a00:1450:4001:80b::200e"], ["::ffff:8.8.8.8"]])(
        "%s is public",
        (text) => {
            const address = parseIp(text);
            expect(address).not.toBeNull();
            expect(nonPublicReason(address!)).toBeNull();
        },
    );

    it("parses every IPv6 spelling to the same bytes", () => {
        expect(formatIp(parseIpv6("::ffff:127.0.0.1")!)).toBe("0:0:0:0:0:ffff:7f00:1");
        expect(formatIp(parseIpv6("[::1]")!)).toBe("0:0:0:0:0:0:0:1");
        expect(formatIp(parseIpv6("0:0:0:0:0:0:0:1")!)).toBe("0:0:0:0:0:0:0:1");
    });

    it.each([["1.2.3"], ["1.2.3.4.5"], ["01.2.3.4"], ["256.1.1.1"], ["1:2:3:4:5:6:7:8:9"], ["1::2::3"], ["fe80::1%eth0"], ["gggg::1"], ["example.com"]])(
        "%s is not an IP literal",
        (text) => expect(parseIp(text)).toBeNull(),
    );
});

describe("UrlGuard (public web policy)", () => {
    const guard = new UrlGuard(resolverFrom({
        "example.com": [PUBLIC_V4, PUBLIC_V6],
        "mixed.example": [PUBLIC_V4, "10.0.0.5"],
        "rebind.example": ["127.0.0.1"],
        "mapped.example": ["::ffff:192.168.0.1"],
        "metadata.example": ["169.254.169.254"],
        "garbage.example": ["not-an-ip"],
        "empty.example": [],
    }));

    it("accepts a public page and pins the first validated address", async () => {
        const verdict = await guard.check("https://example.com/path?q=1#section");
        expect(verdict).toMatchObject({ ok: true, hostname: "example.com", port: 443, address: PUBLIC_V4, family: 4, url: "https://example.com/path?q=1" });
    });

    it("uses the public web policy unless a test builds its own", () => {
        expect(guard.policy).toBe(PUBLIC_WEB_POLICY);
        expect(Object.isFrozen(PUBLIC_WEB_POLICY)).toBe(true);
    });

    it.each([
        ["http://127.0.0.1/", "non_public_address"],
        ["http://[::1]/", "non_public_address"],
        ["http://[::ffff:127.0.0.1]/", "non_public_address"],
        ["http://[::ffff:7f00:1]/", "non_public_address"],
        ["http://169.254.169.254/latest/meta-data/", "non_public_address"],
        ["http://0x7f.1/", "non_public_address"], // WHATWG URL → 127.0.0.1
        ["http://2130706433/", "non_public_address"], // decimal 127.0.0.1
        ["http://017700000001/", "non_public_address"], // octal 127.0.0.1
        ["http://0/", "non_public_address"],
        ["http://10.0.0.1/", "non_public_address"],
        ["http://100.64.1.1/", "non_public_address"],
        ["http://[fd00::1]/", "non_public_address"],
        ["http://[fe80::1]/", "non_public_address"],
        ["http://localhost/", "local_name"],
        ["http://LOCALHOST./", "local_name"],
        ["http://api.localhost/", "local_name"],
        ["http://printer.local/", "local_name"],
        ["http://metadata.google.internal/", "local_name"],
        ["http://mongodb:27017/", "port"],
        ["http://mongodb/", "local_name"],
        ["https://example.com:8443/", "port"],
        ["http://example.com:443/", "port"],
        ["https://example.com:80/", "port"],
        ["http://example.com:22/", "port"],
        ["https://user:secret@example.com/", "credentials"],
        ["https://user@example.com/", "credentials"],
        ["ftp://example.com/", "scheme"],
        ["file:///etc/passwd", "scheme"],
        ["javascript:alert(1)", "scheme"],
        ["data:text/html,<h1>x</h1>", "scheme"],
        ["gopher://example.com/", "scheme"],
        ["not a url", "invalid_url"],
        ["", "invalid_url"],
        [`https://example.com/${"a".repeat(2100)}`, "too_long"],
        ["https://mixed.example/", "non_public_address"],
        ["https://rebind.example/", "non_public_address"],
        ["https://mapped.example/", "non_public_address"],
        ["https://metadata.example/", "non_public_address"],
        ["https://garbage.example/", "non_public_address"],
        ["https://empty.example/", "dns_failed"],
        ["https://unknown.example/", "dns_failed"],
    ])("refuses %s (%s)", async (url, code) => {
        const verdict = await guard.check(url);
        expect(verdict.ok).toBe(false);
        if (!verdict.ok) expect(verdict.code).toBe(code);
    });

    it("re-resolves on every check: a name that rebinds to a private address is refused the second time", async () => {
        let calls = 0;
        const rebinding = new UrlGuard(async () => (calls++ === 0 ? [PUBLIC_V4] : ["127.0.0.1"]));
        expect((await rebinding.check("https://flip.example/")).ok).toBe(true);
        const second = await rebinding.check("https://flip.example/next");
        expect(second).toMatchObject({ ok: false, code: "non_public_address" });
    });

    it("checks bare hosts (proxy CONNECT) with the same rules", async () => {
        expect((await guard.checkHost("example.com", 443)).ok).toBe(true);
        expect(await guard.checkHost("example.com", 8443)).toMatchObject({ ok: false, code: "port" });
        expect(await guard.checkHost("::1", 443)).toMatchObject({ ok: false, code: "non_public_address" });
        expect(await guard.checkHost("10.0.0.1", 443)).toMatchObject({ ok: false, code: "non_public_address" });
    });
});
