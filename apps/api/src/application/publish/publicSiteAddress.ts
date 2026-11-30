import type { PlatformConfig, PublicSitesConfig } from "../../domain/entities/PlatformConfig";

/**
 * The one rule for a published site's public address (Rule Zero: one rule, one place).
 *
 * Every response that shows or shares a site link — the publish dialog, the project list, the
 * superadmin project registry — goes through `resolvePublicSiteUrl`. Nothing stores the result:
 * deployments keep only `/p/{publishId}` plus an optional `customSlug`, so changing the mode or
 * the domain (a server or domain move) re-addresses every existing site at once.
 *
 * Serving never depends on the mode: the API answers `/p/{publishId}/` and `/{slug}/` in both.
 */

/** Installations that predate the setting, and fresh ones, address sites by path. */
export const DEFAULT_PUBLIC_SITES_CONFIG: PublicSitesConfig = { urlMode: "path", publicDomain: "", sitesOrigin: "" };

export function resolvePublicSitesConfig(config: Pick<PlatformConfig, "publicSites"> | null | undefined): PublicSitesConfig {
    const stored = config?.publicSites;
    if (!stored) return { ...DEFAULT_PUBLIC_SITES_CONFIG };
    const port = Number(stored.publicPort);
    return {
        urlMode: stored.urlMode === "subdomain" ? "subdomain" : "path",
        publicDomain: (stored.publicDomain ?? "").trim().toLowerCase(),
        ...(Number.isInteger(port) && port > 0 && port !== 443 ? { publicPort: port } : {}),
        ...labelList("shortLinkLabels", stored.shortLinkLabels),
        ...labelList("reservedLabels", stored.reservedLabels),
        sitesOrigin: (stored.sitesOrigin ?? "").trim().replace(/\/+$/, ""),
    };
}

function labelList<K extends "shortLinkLabels" | "reservedLabels">(key: K, value: unknown): Partial<Record<K, string[]>> {
    if (!Array.isArray(value)) return {};
    const labels = value.map((label) => String(label).trim().toLowerCase()).filter(Boolean);
    return labels.length ? ({ [key]: labels } as Partial<Record<K, string[]>>) : {};
}

export interface AddressableDeployment {
    publishId: string;
    customSlug?: string | null;
}

/**
 * Subdomain mode: `https://{slug|publishId}.{publicDomain}` (absolute).
 * Path mode: `{sitesOrigin}/{slug}/`, or `{sitesOrigin}/p/{publishId}/` for a site without a slug.
 * Without a sitesOrigin the address is origin-relative — the client resolves it against its API
 * origin (a separate host on a split app/api deployment).
 *
 * The superadmin cannot save subdomain mode without a valid domain (publicSitesConfigSchema), so an
 * empty domain here means a document edited outside the API; it is addressed by path rather than
 * producing `https://slug.` — the same result the platform gave before the setting existed.
 */
export function resolvePublicSiteUrl(deployment: AddressableDeployment, config: PublicSitesConfig): string {
    const slug = deployment.customSlug?.trim() || null;
    if (config.urlMode === "subdomain" && config.publicDomain) {
        // A slug the hosting side uses for something else cannot name the site: use its publishId.
        const label = slug && !config.reservedLabels?.includes(slug) ? slug : deployment.publishId;
        // A short link kept on the hosting side answers on the standard port (and redirects).
        const shortLink = config.shortLinkLabels?.includes(label) ?? false;
        const port = !shortLink && config.publicPort && config.publicPort !== 443 ? `:${config.publicPort}` : "";
        return `https://${label}.${config.publicDomain}${port}`;
    }
    return pathAddress(deployment, config);
}

function pathAddress(deployment: AddressableDeployment, config: PublicSitesConfig): string {
    const slug = deployment.customSlug?.trim() || null;
    const path = slug ? `/${slug}/` : `/p/${deployment.publishId}/`;
    return config.sitesOrigin ? `${config.sitesOrigin}${path}` : path;
}

/**
 * The beta address (PROJECT_DATA_STORE.md §10.1): in subdomain mode with a sites origin, the same
 * site is also reachable by path there, for testing before the subdomain link is shared. Null in
 * every other configuration, where the one address is resolvePublicSiteUrl's.
 */
export function resolveBetaSiteUrl(deployment: AddressableDeployment, config: PublicSitesConfig): string | null {
    if (config.urlMode !== "subdomain" || !config.publicDomain || !config.sitesOrigin) return null;
    return pathAddress(deployment, config);
}

/**
 * Subdomain mode: the site label of a request on `{label}.{publicDomain}` — a slug or a publishId,
 * one DNS label. Such a host belongs to that one site: it serves its pages at its root and nothing
 * else (no other site by path, no /v1). Null for every other host or configuration.
 */
export function subdomainSiteLabel(hostname: string, config: PublicSitesConfig): string | null {
    if (config.urlMode !== "subdomain" || !config.publicDomain) return null;
    const host = hostname.toLowerCase();
    const suffix = `.${config.publicDomain}`;
    if (!host.endsWith(suffix)) return null;
    const label = host.slice(0, -suffix.length);
    return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ? label : null;
}

// ── Site content is never executed on the app's origin ────────────────────────────────────────
//
// A published site runs code written by any user. On the app's own origin that code shares the
// app's storage — the session tokens in localStorage — so a site opened by a logged-in superadmin
// could act as them. Requests for site content that arrive on an app host are therefore redirected
// to the site's own address, or refused when the installation has none to offer.

/** Hostnames of the app's own origins, from CORS_ORIGIN ("*" or unset: none known, e.g. local dev). */
export function appHostnames(corsOrigin: string | undefined): string[] {
    return (corsOrigin ?? "")
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry && entry !== "*")
        .map((entry) => {
            try { return new URL(entry).hostname.toLowerCase(); } catch { return ""; }
        })
        .filter(Boolean);
}

export type SiteRequestDecision =
    | { action: "serve" }
    | { action: "redirect"; location: string }
    | { action: "refuse"; reason: string };

/**
 * `sitePath` is the part of the request after the site's own prefix (`/{slug}` or `/p/{id}`),
 * query string included — "/" for the index, "/style.css", "/data/rows.json".
 */
export function decideSiteRequest(input: {
    requestHostname: string;
    appHosts: string[];
    config: PublicSitesConfig;
    deployment: AddressableDeployment | null;
    publishId: string;
    sitePath: string;
}): SiteRequestDecision {
    const host = input.requestHostname.toLowerCase();

    // A site's own subdomain serves that site at its root only. A path address (/p/{id}/,
    // /{slug}/) arriving there would run another site on this site's origin: refused.
    // An app host is never a site host, even when it is shaped like one (app.{publicDomain}).
    if (!input.appHosts.includes(host) && subdomainSiteLabel(host, input.config)) {
        return { action: "refuse", reason: "path addresses are not served on a site's own subdomain" };
    }

    // A configured sites origin is an allow-list, not a deny-list of app hosts: site content is
    // served on that host only, so an app hostname missing from CORS_ORIGIN (or CORS_ORIGIN="*")
    // cannot reopen same-origin execution. Every other host is sent to the same file there.
    if (input.config.urlMode === "path" && input.config.sitesOrigin) {
        const sitesHost = new URL(input.config.sitesOrigin).hostname.toLowerCase();
        // A sites origin on an app host is no separation at all: refuse rather than serve there.
        if (input.appHosts.includes(sitesHost)) {
            return { action: "refuse", reason: "the configured sites origin is an app host; set a separate host in /admin/config" };
        }
        if (host === sitesHost) return { action: "serve" };
        const target = resolvePublicSiteUrl(input.deployment ?? { publishId: input.publishId, customSlug: null }, input.config);
        const location = `${target.replace(/\/+$/, "")}${input.sitePath.startsWith("/") ? input.sitePath : `/${input.sitePath}`}`;
        return { action: "redirect", location };
    }

    if (!input.appHosts.includes(host)) return { action: "serve" };

    const target = resolvePublicSiteUrl(input.deployment ?? { publishId: input.publishId, customSlug: null }, input.config);
    if (/^https?:\/\//i.test(target)) {
        const base = target.replace(/\/+$/, "");
        const location = `${base}${input.sitePath.startsWith("/") ? input.sitePath : `/${input.sitePath}`}`;
        if (new URL(location).hostname.toLowerCase() !== host) return { action: "redirect", location };
    }
    return {
        action: "refuse",
        reason: "published sites are not served on the app origin; set a sites origin (path mode) or a public domain (subdomain mode) in /admin/config",
    };
}
