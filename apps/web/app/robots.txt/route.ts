import { appRobotsTxt, readInstanceIndexing } from "@/lib/instanceIndexing";

/**
 * robots.txt of the app's own origin (SEO_PUBLISHED_SITES.md, installation-wide indexing): on an
 * instance that is never indexed (PlatformConfig.seo.indexing false, e.g. staging) it disallows
 * everything. While the setting has never been readable it answers 503, which crawlers treat as
 * "do not crawl for now" — never an Allow the instance may not want.
 */
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
    const indexing = await readInstanceIndexing();
    if (indexing === null) {
        return new Response("Service unavailable\n", {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "60", "cache-control": "no-store" },
        });
    }
    return new Response(appRobotsTxt(indexing), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" },
    });
}
