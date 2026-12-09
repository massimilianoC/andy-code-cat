/**
 * The kiosk page's analytics beacon (docs/specs/KIOSK_MODE.md §11, Hub Analytics):
 *   POST /v1/kiosks/:slug/beacon     {"t":"visit"} | {"t":"play","i":"<itemId>"}
 *
 * The anonymous analytics of published sites (PROJECT_HUB_SPEC.md §7, A1/A1b), applied to a kiosk:
 * a kiosk is a project (§12.4), so its page's visits are counted by SiteVisitCounter and its plays
 * (a guest opening an item) by SiteEventCounter as the "pages" of the kiosk's project id. Same
 * counters, same daily aggregates, same rules: no cookie, no identifier, the day's salt in memory.
 *
 * Like the site beacon it always answers 204 and drops what it cannot count: an unknown or paused
 * kiosk, a body that is not the envelope, an item guests cannot see, a request not from an app page.
 * Mounted with the public kiosk routes, before the global JSON parser (its body is text: sendBeacon).
 */
import express, { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { KIOSK_BEACON_MAX_BYTES, kioskBeaconSchema, kioskSlugSchema } from "@andy-code-cat/contracts";
import { env } from "../../../config";
import { SiteVisitCounter } from "../../../application/analytics/SiteVisitCounter";
import { SiteEventCounter } from "../../../application/analytics/SiteEventCounter";
import { appHostnames } from "../../../application/publish/publicSiteAddress";
import { composeReadPublicKiosk } from "../../../composition/composeKiosk";
import { MongoSiteEventRepository } from "../../../infra/repositories/MongoSiteEventRepository";
import { MongoSiteVisitRepository } from "../../../infra/repositories/MongoSiteVisitRepository";
import { fromAppOrigin } from "./kioskRoutes";

const FLUSH_MS = 60_000;

/** The aggregates' `publishId` of a kiosk's page: one per kiosk, never a site's (those are 6–12 a-z0-9). */
export function kioskAnalyticsPublishId(kioskId: string): string {
    return `kiosk-${kioskId}`;
}

let counters: { visits: SiteVisitCounter; events: SiteEventCounter } | null = null;

/** One pair of counters per process, flushed every minute and on SIGTERM (as publishRoutes' own). */
function kioskCounters(): { visits: SiteVisitCounter; events: SiteEventCounter } {
    if (counters) return counters;
    const created = {
        visits: new SiteVisitCounter({ repository: new MongoSiteVisitRepository(), appHosts: appHostnames(env.CORS_ORIGIN) }),
        events: new SiteEventCounter({ repository: new MongoSiteEventRepository() }),
    };
    counters = created;
    const timer = setInterval(() => {
        void flushKioskAnalytics().catch((error: unknown) => {
            console.warn("[kiosk-analytics] flush failed; kept for the next one", { error: error instanceof Error ? error.name : "unknown" });
        });
    }, FLUSH_MS);
    timer.unref();
    if (process.env.NODE_ENV !== "test") {
        process.once("SIGTERM", () => {
            clearInterval(timer);
            void flushKioskAnalytics().catch(() => undefined);
        });
    }
    return created;
}

/** Writes what was counted (the minute's flush; tests call it directly). */
export async function flushKioskAnalytics(): Promise<void> {
    if (!counters) return;
    await Promise.all([counters.visits.flush(), counters.events.flush()]);
}

export function createKioskBeaconRoutes(): Router {
    const router = Router();
    const read = composeReadPublicKiosk();
    const appHosts = appHostnames(env.CORS_ORIGIN);
    const { visits, events } = kioskCounters();
    // Per IP, before any work: a page sends one visit and one beacon per opened item.
    const limiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });

    router.post("/kiosks/:slug/beacon", limiter, express.text({ type: "*/*", limit: KIOSK_BEACON_MAX_BYTES }), async (req: Request, res: Response) => {
        // Always 204: a beacon has nobody to tell.
        res.status(204).end();
        try {
            const slug = String(req.params.slug ?? "");
            if (!kioskSlugSchema.safeParse(slug).success || typeof req.body !== "string" || !fromAppOrigin(req, appHosts)) return;
            const parsed = kioskBeaconSchema.safeParse(JSON.parse(req.body));
            if (!parsed.success) return;
            const kiosk = await read.kiosk(slug);
            if (!kiosk) return;
            // The owner opening their own kiosk from Andy ("Apri come ospite" adds ?from=andy).
            const internal = /[?&]from=andy(?:[&#]|$)/.test(String(req.get("referer") ?? ""));
            const publishId = kioskAnalyticsPublishId(kiosk.id);
            if (parsed.data.t === "visit") {
                visits.count({
                    ownerUserId: kiosk.ownerUserId,
                    projectId: kiosk.id,
                    publishId,
                    path: "/",
                    ip: req.ip ?? "",
                    userAgent: String(req.headers["user-agent"] ?? "").slice(0, 400),
                    // The beacon's Referer is the kiosk page itself, not where the guest came from.
                    referrer: undefined,
                    host: req.hostname,
                    fromApp: internal,
                });
                return;
            }
            // A play counts only for an item guests can open on this kiosk now.
            if (!(await read.item(kiosk, parsed.data.i))) return;
            events.count({ t: "page", p: parsed.data.i }, { ownerUserId: kiosk.ownerUserId, projectId: kiosk.id, publishId, internal });
        } catch {
            // malformed beacon: nothing to count
        }
    });
    return router;
}
