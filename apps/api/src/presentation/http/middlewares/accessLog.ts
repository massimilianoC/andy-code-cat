/**
 * The API's access log (morgan). The formats are morgan's own "combined" (production) and "dev",
 * with one change: the URL is printed through `:safe-url`, which blanks the value of query
 * parameters that carry a credential. No format prints a request header other than Referer and
 * User-Agent, so a credential sent in a header (a kiosk guest's run ticket, X-Kiosk-Ticket, or the
 * Authorization bearer) never reaches the log.
 *
 * `ticket` is the kiosk guest run ticket of pages opened before it moved to the X-Kiosk-Ticket
 * header (KIOSK_MODE.md §11): the route still reads it for one release.
 */
import type { IncomingMessage, ServerResponse } from "http";
import morgan from "morgan";

/** Query parameters whose value is a credential: printed as "[redacted]". */
const SECRET_QUERY_PARAMS = ["ticket"] as const;
const SECRET_QUERY_RE = new RegExp(`([?&](?:${SECRET_QUERY_PARAMS.join("|")})=)[^&#]*`, "gi");

export function redactUrlSecrets(url: string): string {
    return url.replace(SECRET_QUERY_RE, "$1[redacted]");
}

/** morgan's "combined", with `:safe-url` for `:url`. */
export const ACCESS_LOG_COMBINED = ':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"';
/** morgan's "dev" (uncoloured), with `:safe-url` for `:url`. */
export const ACCESS_LOG_DEV = ":method :safe-url :status :response-time ms - :res[content-length]";

morgan.token("safe-url", (req: IncomingMessage) => redactUrlSecrets((req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? ""));

export function accessLog(production: boolean, options: morgan.Options<IncomingMessage, ServerResponse> = {}) {
    return morgan(production ? ACCESS_LOG_COMBINED : ACCESS_LOG_DEV, options);
}
