/**
 * Runtime statistics of published sites (PROJECT_HUB_SPEC.md §7, A1b/A2): a runtime module the
 * platform adds to every PUBLISHED site, with its endpoint — inert in the ZIP export (same bundle,
 * no endpoint, sends nothing), absent from previews, never written by the model. It reports what the page itself knows and the server cannot see: page changes
 * of multi-page sites, form outcomes, refused runtime calls and JavaScript errors.
 *
 * Anonymous by construction: no cookie, no identifier, no storage; each beacon carries an event
 * type and a few bounded fields; the server only adds them to daily totals.
 */
import { z } from "zod";

/** What a published site posts to `POST /p/{publishId}/_pf/events` (navigator.sendBeacon). */
export const siteEventSchema = z.discriminatedUnion("t", [
    z.object({ t: z.literal("page"), p: z.string().trim().min(1).max(48) }).strict(),
    z.object({ t: z.literal("form"), s: z.enum(["stored", "failed"]) }).strict(),
    z.object({ t: z.literal("refused"), c: z.string().trim().min(1).max(64) }).strict(),
    z.object({
        t: z.literal("error"),
        m: z.string().max(160),
        f: z.string().max(60).optional(),
        l: z.number().int().min(0).max(1_000_000).optional(),
    }).strict(),
]);
export type SiteEvent = z.infer<typeof siteEventSchema>;

/** Same-origin endpoint of a published site's statistics beacons. */
export function siteEventsPath(publishId: string): string {
    return `/p/${publishId}/_pf/events`;
}

/** Beacons one page view may send at most; errors at most. */
export const SITE_EVENTS_MAX_PER_PAGE = 60;
export const SITE_EVENTS_MAX_ERRORS_PER_PAGE = 5;

/** Body of a `(core, Andy)` module function (see andyRuntimeModules.ts). */
export const ANDY_ANALYTICS_SOURCE = String.raw`
var cfg = core.config().analytics;
if (!cfg || typeof cfg.endpoint !== "string" || !navigator.sendBeacon) return;
var sent = 0;
var errors = 0;
function send(type, data) {
  if (sent >= ${SITE_EVENTS_MAX_PER_PAGE}) return;
  sent++;
  try { navigator.sendBeacon(cfg.endpoint, JSON.stringify(Object.assign({ t: type }, data || {}))); } catch (e) {}
}
function text(value, max) { return String(value == null ? "" : value).slice(0, max); }
document.addEventListener("andy:site-page", function (e) {
  var d = e.detail || {};
  if (d.id) send("page", { p: text(d.id, 48) });
});
document.addEventListener("pf:form-capture", function (e) {
  var d = e.detail || {};
  if (d.status === "stored" || d.status === "failed") send("form", { s: d.status });
});
document.addEventListener("andy:refused", function (e) {
  var d = e.detail || {};
  send("refused", { c: text(text(d.capability, 24) + "." + text(d.code, 38), 64) });
});
function error(message, file, line) {
  if (errors >= ${SITE_EVENTS_MAX_ERRORS_PER_PAGE}) return;
  errors++;
  var name = text(file, 400).split(/[?#]/)[0].split("/").pop();
  send("error", { m: text(message || "error", 160), f: text(name, 60), l: Math.max(0, Math.min(1000000, Number(line) || 0)) });
}
window.addEventListener("error", function (e) { if (e && e.message) error(e.message, e.filename, e.lineno); });
window.addEventListener("unhandledrejection", function (e) {
  var r = e ? e.reason : null;
  error(r && r.message ? r.message : r, "promise", 0);
});
`;

/** Owner's report of a site's runtime statistics over a range of UTC days. */
export interface SiteEventsReportDto {
    from: string;
    to: string;
    /** Multi-page sites: page id → external views. */
    pages: Array<{ page: string; views: number }>;
    forms: { stored: number; failed: number };
    refused: Array<{ code: string; count: number }>;
    /** Most frequent first; owner's own views included. */
    errors: Array<{ message: string; file: string; line: number; count: number; lastDay: string }>;
}
