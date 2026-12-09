/**
 * The account links (SERVICE_PLANS_AND_PAYMENTS.md §2.1) carry their token in the URL fragment,
 * `#t=…`: a fragment never reaches the server, its access logs, a proxy or a `Referer`. The page reads
 * it, removes it from the address bar and posts it to the API.
 */

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32,128}$/;

/** The token of a `#t=…` fragment, or null when there is none or it has the wrong shape. */
export function readLinkToken(hash: string): string | null {
    const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
    const token = new URLSearchParams(fragment).get("t")?.trim() ?? "";
    return TOKEN_SHAPE.test(token) ? token : null;
}

/**
 * Reads the token from the current address and takes the fragment out of it (history and a copied
 * address no longer hold it). Null outside the browser.
 */
export function takeLinkTokenFromLocation(): string | null {
    if (typeof window === "undefined") return null;
    const token = readLinkToken(window.location.hash);
    if (window.location.hash) {
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
    }
    return token;
}
