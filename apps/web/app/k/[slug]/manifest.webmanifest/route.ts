import type { KioskPublicDto } from "@andy-code-cat/contracts";
import { isKioskSlugShape, kioskWebManifest } from "@/lib/kiosk/kioskPwa";

/**
 * The kiosk's web app manifest (docs/specs/KIOSK_MODE.md §6 step B): name from the kiosk's public
 * read, read by the web server from the API's internal address (as middleware.ts forwards sites).
 * When the read fails (unknown or paused kiosk, API unreachable) the slug names the app: the
 * manifest stays valid and the page itself says what is wrong.
 */
const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? "http://api:4000";

export const dynamic = "force-dynamic";

async function kioskTitle(slug: string): Promise<string | null> {
    try {
        const response = await fetch(`${API_INTERNAL_URL}/v1/kiosks/${encodeURIComponent(slug)}`, {
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(2_500),
            next: { revalidate: 300 },
        });
        if (!response.ok) return null;
        const body = (await response.json()) as { kiosk?: Pick<KioskPublicDto, "title"> };
        return typeof body.kiosk?.title === "string" ? body.kiosk.title : null;
    } catch {
        return null;
    }
}

export async function GET(request: Request, { params }: { params: { slug: string } }) {
    const slug = String(params.slug ?? "");
    if (!isKioskSlugShape(slug)) return new Response("Not found", { status: 404 });
    const lang = (request.headers.get("accept-language") ?? "").toLowerCase().startsWith("en") ? "en" : "it";
    const manifest = kioskWebManifest({ slug, title: await kioskTitle(slug), lang });
    return new Response(JSON.stringify(manifest), {
        headers: {
            "content-type": "application/manifest+json; charset=utf-8",
            "cache-control": "public, max-age=300",
        },
    });
}
