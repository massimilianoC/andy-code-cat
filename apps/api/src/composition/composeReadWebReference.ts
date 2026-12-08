/**
 * Composition of the web-reference module (docs/specs/WEB_REFERENCE_MODULE.md). Takes no argument on
 * purpose: the guard always uses PUBLIC_WEB_POLICY and the system DNS resolver; nothing a caller,
 * a request or an environment variable provides can widen what may be fetched.
 *
 * Keep one instance per process (worker, API) so the 1 request/s per host spacing holds across calls.
 */
import { ReadWebReference } from "../application/webReference/ReadWebReference";
import { PUBLIC_WEB_POLICY, UrlGuard } from "../domain/webReference/urlGuard";
import { dnsHostResolver } from "../infra/webReference/dnsHostResolver";
import { PuppeteerWebPageCapturer } from "../infra/webReference/PuppeteerWebPageCapturer";
import { UndiciStaticPageFetcher } from "../infra/webReference/UndiciStaticPageFetcher";

export function composeReadWebReference(): ReadWebReference {
    const guard = new UrlGuard(dnsHostResolver, PUBLIC_WEB_POLICY);
    return new ReadWebReference({
        guard,
        fetcher: new UndiciStaticPageFetcher(guard),
        capturer: new PuppeteerWebPageCapturer(guard),
    });
}
