import { NextResponse, type NextRequest } from "next/server";
import { decideWebRoute } from "./lib/publishedSiteRouting";
import { getApiInternalUrl } from "./lib/api/apiBase";
import { APP_NOINDEX_HEADER, readInstanceIndexing } from "./lib/instanceIndexing";

/**
 * Internal address of the API as seen from the web server: `API_INTERNAL_URL` (lib/api/apiBase.ts;
 * "api" is the service name in every compose stack). Override it only for a non-compose dev setup.
 */
export async function middleware(request: NextRequest) {
    const { pathname, search } = request.nextUrl;
    const decision = decideWebRoute(pathname);

    if (decision.kind === "published-site") {
        // The API decides whether a site may run on this host (never on the app's own origin), so
        // it must see the host the browser asked for, not api:4000.
        const headers = new Headers(request.headers);
        headers.set("x-forwarded-host", request.headers.get("host") ?? request.nextUrl.host);
        return NextResponse.rewrite(new URL(`${decision.apiPath}${search}`, getApiInternalUrl()), { request: { headers } });
    }
    if (decision.kind === "strip-trailing-slash") {
        // A plain URL, not nextUrl.clone(): NextURL re-applies the incoming trailing slash when it
        // is serialised, which turned this redirect into a /login/ -> /login/ loop.
        return NextResponse.redirect(new URL(`${decision.pathname}${search}`, request.url), 308);
    }
    const response = NextResponse.next();
    // An instance that is never indexed (PlatformConfig.seo.indexing false, e.g. staging): every app
    // page says so (SEO_PUBLISHED_SITES.md). The setting is read from the API, a minute at most old.
    if ((await readInstanceIndexing()) === false) response.headers.set("X-Robots-Tag", APP_NOINDEX_HEADER);
    return response;
}

export const config = {
    // Everything except Next's own assets; app routes pass through (with the instance's noindex).
    matcher: ["/((?!_next/).*)"],
};
