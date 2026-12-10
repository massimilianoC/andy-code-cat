import { describe, it, expect } from "vitest";
import { isKioskSlug, kioskSlugFormatSchema, publicSitesConfigSchema, SLUG_BLACKLIST } from "@andy-code-cat/contracts";
import {
    appHostnames,
    decideSiteRequest,
    DEFAULT_PUBLIC_SITES_CONFIG,
    kioskHostRedirect,
    resolveBetaSiteUrl,
    resolveKioskPublicUrl,
    resolvePublicSitesConfig,
    resolvePublicSiteUrl,
    subdomainSiteLabel,
} from "../publicSiteAddress";

const withSlug = { publishId: "ab12cd34", customSlug: "my-site" };
const withoutSlug = { publishId: "ab12cd34", customSlug: null };

describe("resolvePublicSiteUrl — the one address rule", () => {
    it("path mode: /{slug}/ for a slugged site, /p/{publishId}/ otherwise (origin-relative)", () => {
        const cfg = { urlMode: "path" as const, publicDomain: "", sitesOrigin: "" };
        expect(resolvePublicSiteUrl(withSlug, cfg)).toBe("/my-site/");
        expect(resolvePublicSiteUrl(withoutSlug, cfg)).toBe("/p/ab12cd34/");
    });

    it("path mode ignores a stored domain — the address follows the installation's own origin", () => {
        const cfg = { urlMode: "path" as const, publicDomain: "old-domain.example", sitesOrigin: "" };
        expect(resolvePublicSiteUrl(withSlug, cfg)).toBe("/my-site/");
    });

    it("subdomain mode: https://{slug|publishId}.{domain}", () => {
        const cfg = { urlMode: "subdomain" as const, publicDomain: "sites.example.com", sitesOrigin: "" };
        expect(resolvePublicSiteUrl(withSlug, cfg)).toBe("https://my-site.sites.example.com");
        expect(resolvePublicSiteUrl(withoutSlug, cfg)).toBe("https://ab12cd34.sites.example.com");
    });

    it("subdomain mode without a domain (document edited outside the API) is addressed by path", () => {
        expect(resolvePublicSiteUrl(withSlug, { urlMode: "subdomain", publicDomain: "", sitesOrigin: "" })).toBe("/my-site/");
    });

    it("an empty or whitespace slug counts as no slug", () => {
        expect(resolvePublicSiteUrl({ publishId: "ab12cd34", customSlug: "  " }, DEFAULT_PUBLIC_SITES_CONFIG)).toBe("/p/ab12cd34/");
    });
});

describe("resolvePublicSitesConfig", () => {
    it("defaults to path mode when the setting was never saved", () => {
        expect(resolvePublicSitesConfig(null)).toEqual({ urlMode: "path", publicDomain: "", sitesOrigin: "" });
        expect(resolvePublicSitesConfig({ publicSites: undefined })).toEqual({ urlMode: "path", publicDomain: "", sitesOrigin: "" });
    });

    it("normalises the stored domain", () => {
        expect(resolvePublicSitesConfig({ publicSites: { urlMode: "subdomain", publicDomain: " Example.COM ", sitesOrigin: "https://sites.example.com/" } }))
            .toEqual({ urlMode: "subdomain", publicDomain: "example.com", sitesOrigin: "https://sites.example.com" });
    });
});

describe("publicSitesConfigSchema — what the superadmin can save", () => {
    it("accepts path mode with or without a domain", () => {
        expect(publicSitesConfigSchema.safeParse({ urlMode: "path", publicDomain: "" }).success).toBe(true);
        expect(publicSitesConfigSchema.safeParse({ urlMode: "path" }).success).toBe(true);
    });

    it("accepts subdomain mode only with a bare public domain", () => {
        expect(publicSitesConfigSchema.safeParse({ urlMode: "subdomain", publicDomain: "sites.example.com" }).success).toBe(true);
        for (const bad of ["", "localhost", "app.example.test:8443", "https://example.com", "example.com/sites", "dev.localhost", "nodot"]) {
            expect(publicSitesConfigSchema.safeParse({ urlMode: "subdomain", publicDomain: bad }).success, bad).toBe(false);
        }
    });

    it("rejects an unknown mode", () => {
        expect(publicSitesConfigSchema.safeParse({ urlMode: "folder", publicDomain: "" }).success).toBe(false);
    });
});

describe("path mode with a separate sites origin", () => {
    const cfg = { urlMode: "path" as const, publicDomain: "", sitesOrigin: "https://sites.example.test:8443" };

    it("addresses sites on the sites origin", () => {
        expect(resolvePublicSiteUrl(withSlug, cfg)).toBe("https://sites.example.test:8443/my-site/");
        expect(resolvePublicSiteUrl(withoutSlug, cfg)).toBe("https://sites.example.test:8443/p/ab12cd34/");
    });

    it("rejects a sites origin with a path, a non-http scheme or no scheme", () => {
        for (const bad of ["https://sites.example.com/x", "ftp://sites.example.com", "sites.example.com"]) {
            expect(publicSitesConfigSchema.safeParse({ urlMode: "path", sitesOrigin: bad }).success, bad).toBe(false);
        }
        expect(publicSitesConfigSchema.parse({ urlMode: "path", sitesOrigin: "https://sites.example.com:8443/" }).sitesOrigin)
            .toBe("https://sites.example.com:8443");
    });
});

describe("decideSiteRequest — site code never runs on the app origin", () => {
    const appHosts = appHostnames("https://app.example.test:8443");
    const path = { urlMode: "path" as const, publicDomain: "", sitesOrigin: "https://sites.example.test:8443" };

    it("reads app hostnames from CORS_ORIGIN, ignoring * and garbage", () => {
        expect(appHostnames("https://app.example.com, https://admin.example.com:8443")).toEqual(["app.example.com", "admin.example.com"]);
        expect(appHostnames("*")).toEqual([]);
        expect(appHostnames(undefined)).toEqual([]);
        expect(appHostnames("not a url")).toEqual([]);
    });

    it("serves on any host that is not an app host", () => {
        expect(decideSiteRequest({ requestHostname: "sites.example.test", appHosts, config: path, deployment: withSlug, publishId: "ab12cd34", sitePath: "/" }))
            .toEqual({ action: "serve" });
        const noOrigin = { urlMode: "path" as const, publicDomain: "", sitesOrigin: "" };
        expect(decideSiteRequest({ requestHostname: "anything", appHosts: [], config: noOrigin, deployment: withSlug, publishId: "ab12cd34", sitePath: "/" }))
            .toEqual({ action: "serve" });
    });

    it("with a sites origin, only the sites host serves — any other host (even one missing from CORS_ORIGIN) is redirected", () => {
        expect(decideSiteRequest({ requestHostname: "forgotten-alias.example", appHosts: [], config: path, deployment: withSlug, publishId: "ab12cd34", sitePath: "/x.css" }))
            .toEqual({ action: "redirect", location: "https://sites.example.test:8443/my-site/x.css" });
    });

    it("redirects an app-host request to the same file on the site's own address — old links keep working", () => {
        expect(decideSiteRequest({ requestHostname: "app.example.test", appHosts, config: path, deployment: withSlug, publishId: "ab12cd34", sitePath: "/" }))
            .toEqual({ action: "redirect", location: "https://sites.example.test:8443/my-site/" });
        expect(decideSiteRequest({ requestHostname: "app.example.test", appHosts, config: path, deployment: withSlug, publishId: "ab12cd34", sitePath: "/style.css?v=1" }))
            .toEqual({ action: "redirect", location: "https://sites.example.test:8443/my-site/style.css?v=1" });
        expect(decideSiteRequest({ requestHostname: "app.example.test", appHosts, config: path, deployment: withoutSlug, publishId: "ab12cd34", sitePath: "/data/rows.json" }))
            .toEqual({ action: "redirect", location: "https://sites.example.test:8443/p/ab12cd34/data/rows.json" });
    });

    it("redirects to the subdomain in subdomain mode", () => {
        const sub = { urlMode: "subdomain" as const, publicDomain: "sites.example.com", sitesOrigin: "" };
        expect(decideSiteRequest({ requestHostname: "app.sites.example.com", appHosts: ["app.sites.example.com"], config: sub, deployment: withSlug, publishId: "ab12cd34", sitePath: "/" }))
            .toEqual({ action: "redirect", location: "https://my-site.sites.example.com/" });
    });

    it("refuses on the app host when the installation has no separate address to send it to", () => {
        const noOrigin = { urlMode: "path" as const, publicDomain: "", sitesOrigin: "" };
        expect(decideSiteRequest({ requestHostname: "app.example.test", appHosts, config: noOrigin, deployment: withSlug, publishId: "ab12cd34", sitePath: "/" }).action)
            .toBe("refuse");
        const sameHost = { urlMode: "path" as const, publicDomain: "", sitesOrigin: "https://app.example.test:8443" };
        expect(decideSiteRequest({ requestHostname: "app.example.test", appHosts, config: sameHost, deployment: withSlug, publishId: "ab12cd34", sitePath: "/" }).action)
            .toBe("refuse");
    });
});

describe("subdomain mode with a port and a beta path address", () => {
    const cfg = { urlMode: "subdomain" as const, publicDomain: "demo.example.com", publicPort: 8443, sitesOrigin: "https://sites.example.com:8443" };

    it("puts the port in the subdomain address, and leaves 443 out", () => {
        expect(resolvePublicSiteUrl(withSlug, cfg)).toBe("https://my-site.demo.example.com:8443");
        expect(resolvePublicSiteUrl(withSlug, { ...cfg, publicPort: 443 })).toBe("https://my-site.demo.example.com");
        expect(resolvePublicSitesConfig({ publicSites: { ...cfg, publicPort: 443 } })).not.toHaveProperty("publicPort");
    });

    it("gives the path address on the sites origin as the beta link, only in subdomain mode", () => {
        expect(resolveBetaSiteUrl(withSlug, cfg)).toBe("https://sites.example.com:8443/my-site/");
        expect(resolveBetaSiteUrl(withoutSlug, cfg)).toBe("https://sites.example.com:8443/p/ab12cd34/");
        expect(resolveBetaSiteUrl(withSlug, { ...cfg, sitesOrigin: "" })).toBeNull();
        expect(resolveBetaSiteUrl(withSlug, { ...cfg, urlMode: "path" })).toBeNull();
    });

    it("recognises a site's own subdomain by one DNS label only", () => {
        expect(subdomainSiteLabel("my-site.demo.example.com", cfg)).toBe("my-site");
        expect(subdomainSiteLabel("MY-SITE.demo.example.com", cfg)).toBe("my-site");
        expect(subdomainSiteLabel("a.b.demo.example.com", cfg)).toBeNull();
        expect(subdomainSiteLabel("demo.example.com", cfg)).toBeNull();
        expect(subdomainSiteLabel("my-site.evil-demo.example.com", cfg)).toBeNull();
        expect(subdomainSiteLabel("my-site.demo.example.com", { ...cfg, urlMode: "path" })).toBeNull();
    });

    it("addresses a short-link label without the port", () => {
        const withShort = { ...cfg, shortLinkLabels: ["my-site"] };
        expect(resolvePublicSiteUrl(withSlug, withShort)).toBe("https://my-site.demo.example.com");
        expect(resolvePublicSiteUrl(withoutSlug, withShort)).toBe("https://ab12cd34.demo.example.com:8443");
        expect(resolvePublicSitesConfig({ publicSites: { ...cfg, shortLinkLabels: [" My-Site "] } }).shortLinkLabels).toEqual(["my-site"]);
    });

    it("addresses a site whose slug is reserved by the hosting side by its publishId", () => {
        const withReserved = { ...cfg, reservedLabels: ["my-site"], shortLinkLabels: ["ab12cd34"] };
        expect(resolvePublicSiteUrl(withSlug, withReserved)).toBe("https://ab12cd34.demo.example.com");
        expect(resolvePublicSiteUrl(withSlug, { ...cfg, reservedLabels: ["my-site"] })).toBe("https://ab12cd34.demo.example.com:8443");
    });

    it("refuses path addresses on a site's own subdomain", () => {
        const decision = decideSiteRequest({
            requestHostname: "my-site.demo.example.com", appHosts: ["app.example.com"], config: cfg,
            deployment: withSlug, publishId: "ab12cd34", sitePath: "/",
        });
        expect(decision.action).toBe("refuse");
    });
});

describe("a kiosk's third-level address (KIOSK_MODE.md §6 step B)", () => {
    const sub = { urlMode: "subdomain" as const, publicDomain: "sites.example.com", sitesOrigin: "" };
    const app = "https://app.example.com";

    it("is https://{slug}.{domain} in subdomain mode, with the addresses' port", () => {
        expect(resolveKioskPublicUrl("fiera", sub, app)).toBe("https://fiera.sites.example.com");
        expect(resolveKioskPublicUrl("fiera", { ...sub, publicPort: 8443 }, app)).toBe("https://fiera.sites.example.com:8443");
        expect(resolveKioskPublicUrl("fiera", { ...sub, publicPort: 8443, shortLinkLabels: ["fiera"] }, app)).toBe("https://fiera.sites.example.com");
    });

    it("does not exist in path mode, without a slug, a domain or an https app origin, or for a reserved label", () => {
        expect(resolveKioskPublicUrl("fiera", { urlMode: "path", publicDomain: "", sitesOrigin: "" }, app)).toBeNull();
        expect(resolveKioskPublicUrl(null, sub, app)).toBeNull();
        expect(resolveKioskPublicUrl("fiera", { ...sub, publicDomain: "" }, app)).toBeNull();
        expect(resolveKioskPublicUrl("fiera", sub, null)).toBeNull();
        expect(resolveKioskPublicUrl("fiera", { ...sub, reservedLabels: ["fiera"] }, app)).toBeNull();
    });

    it("host → kiosk: only the root of the label of an active kiosk leads to /k/{slug} on the app origin", () => {
        const redirect = (over: Partial<Parameters<typeof kioskHostRedirect>[0]> = {}) =>
            kioskHostRedirect({ label: "fiera", kioskSlug: "fiera", path: "/", config: sub, appOrigin: `${app}/`, ...over });
        expect(redirect()).toBe("https://app.example.com/k/fiera");
        expect(redirect({ path: "/index.html" })).toBeNull();
        expect(redirect({ kioskSlug: null })).toBeNull();
        expect(redirect({ kioskSlug: "altro" })).toBeNull();
        expect(redirect({ appOrigin: null })).toBeNull();
        expect(redirect({ config: { ...sub, reservedLabels: ["fiera"] } })).toBeNull();
        expect(redirect({ config: { urlMode: "path", publicDomain: "", sitesOrigin: "" } })).toBeNull();
    });

    it("the address shown and the host that answers agree for every reserved name", () => {
        // The UI shows the DTO's publicUrl (resolveKioskPublicUrl); the host is answered only when the
        // label passes the kiosk slug rule. A name a kiosk can hold must be answered on its address.
        let kioskNames = 0;
        for (const name of SLUG_BLACKLIST) {
            if (!kioskSlugFormatSchema.safeParse(name).success) continue;
            kioskNames += 1;
            expect(resolveKioskPublicUrl(name, sub, app), name).toBe(`https://${name}.sites.example.com`);
            expect(isKioskSlug(name), name).toBe(true);
            expect(kioskHostRedirect({ label: name, kioskSlug: name, path: "/", config: sub, appOrigin: app }), name).toBe(`${app}/k/${name}`);
        }
        expect(kioskNames).toBeGreaterThan(0);
    });
});
