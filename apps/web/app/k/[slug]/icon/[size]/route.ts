import { createElement } from "react";
import { ImageResponse } from "next/og";
import { isKioskSlugShape, kioskIconSize, kioskIconSvg } from "@/lib/kiosk/kioskPwa";

/**
 * The kiosk app's icon (docs/specs/KIOSK_MODE.md §6 step B): the platform's cat as SVG
 * (`/k/{slug}/icon/svg`) or as PNG 192 / 512 (`/k/{slug}/icon/192`), rendered from the same SVG.
 * Same icon for every kiosk for now; the slug is in the path so a kiosk's own logo can come later.
 */
export async function GET(_request: Request, { params }: { params: { slug: string; size: string } }) {
    const size = kioskIconSize(String(params.size ?? ""));
    if (!size || !isKioskSlugShape(String(params.slug ?? ""))) return new Response("Not found", { status: 404 });
    const cache = "public, max-age=86400";
    if (size === "svg") {
        return new Response(kioskIconSvg(), { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": cache } });
    }
    const source = `data:image/svg+xml;base64,${Buffer.from(kioskIconSvg(size)).toString("base64")}`;
    const image = new ImageResponse(createElement("img", { src: source, width: size, height: size, alt: "" }), { width: size, height: size });
    image.headers.set("cache-control", cache);
    return image;
}
