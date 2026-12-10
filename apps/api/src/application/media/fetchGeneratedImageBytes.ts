/**
 * Downloads the bytes of an image the provider has already generated and paid for, from the URL its
 * response named (the provider's CDN). Not a provider call: nothing is billed here, the generation
 * was priced and written to the cost ledger by the gateway before this runs.
 */

function inferMimeType(url: string, header: string | null): string {
    if (header?.startsWith("image/")) return header;
    const lower = url.toLowerCase();
    if (lower.includes(".jpg") || lower.includes(".jpeg")) return "image/jpeg";
    if (lower.includes(".webp")) return "image/webp";
    if (lower.includes(".gif")) return "image/gif";
    return "image/png";
}

export async function fetchGeneratedImageBytes(sourceUrl: string): Promise<{ buffer: Buffer; outputMimeType: string }> {
    const imageResponse = await fetch(sourceUrl);
    if (!imageResponse.ok) {
        throw Object.assign(new Error(`Unable to fetch generated image bytes (${imageResponse.status})`), {
            statusCode: imageResponse.status,
        });
    }
    return {
        outputMimeType: inferMimeType(sourceUrl, imageResponse.headers.get("content-type")),
        buffer: Buffer.from(await imageResponse.arrayBuffer()),
    };
}
