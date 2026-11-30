import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { parseSiteDataQueryString, type SiteDataRouteErrorCode } from "@andy-code-cat/contracts";
import type { ReadPublishedSiteData } from "../../../application/siteData/ReadPublishedSiteData";

/**
 * GET /p/{publishId}/_pf/data/{collectionId}[/{key}] — the public read of a published site's
 * records (D3b, PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §8.4). Same origin as the site, like the form
 * submit: a site's subdomain lets this path through (siteHostGate), never /v1.
 *
 * Order: rate limits → host rule of the sites origin → ReadPublishedSiteData (deployment, owner,
 * project, the deployed version's declaration, the collection, the query, published records and
 * public fields only). Refusals carry a code; logs carry ids and the code, never record values.
 */

export interface PublishedSiteDataLimits {
    perIp: number;
    perSite: number;
    windowMs: number;
}

/** A page with lists reads one page per list (and per parent of a nested list): generous, bounded. */
export const DEFAULT_PUBLISHED_SITE_DATA_LIMITS: PublishedSiteDataLimits = {
    perIp: 600,
    perSite: 12_000,
    windowMs: 10 * 60_000,
};

const MESSAGES: Record<SiteDataRouteErrorCode, string> = {
    DATA_SITE_NOT_FOUND: "Not found",
    DATA_SITE_SUSPENDED: "This site is unavailable",
    DATA_SITE_HOST_REFUSED: "Data is not served on this host",
    DATA_RATE_LIMITED: "Too many requests, try again later",
    DATA_UNAVAILABLE: "Temporarily unavailable",
    DATA_COLLECTION_NOT_FOUND: "Collection not found",
    DATA_RECORD_NOT_FOUND: "Record not found",
    DATA_QUERY_INVALID: "Invalid query",
};

function refuse(req: Request, res: Response, status: number, code: SiteDataRouteErrorCode) {
    if (status >= 500 || code === "DATA_SITE_HOST_REFUSED") {
        console.warn("[site-data] refused", {
            publishId: String(req.params.publishId ?? "").slice(0, 16),
            collectionId: String(req.params.collectionId ?? "").slice(0, 32),
            status,
            code,
        });
    }
    res.status(status).setHeader("Cache-Control", "no-store").json({ error: MESSAGES[code], code });
}

export function createPublishedSiteDataRouter(deps: {
    read: Pick<ReadPublishedSiteData, "execute">;
    /** True when the request's host may serve this site (the decideSiteRequest rule). */
    isSiteHost: (req: Request, publishId: string) => Promise<boolean>;
    limits?: PublishedSiteDataLimits;
}): Router {
    const router = Router();
    const limits = deps.limits ?? DEFAULT_PUBLISHED_SITE_DATA_LIMITS;
    const perIp = rateLimit({
        windowMs: limits.windowMs,
        limit: limits.perIp,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (req, res) => refuse(req, res, 429, "DATA_RATE_LIMITED"),
    });
    const perSite = rateLimit({
        windowMs: limits.windowMs,
        limit: limits.perSite,
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: (req) => `site-data:${String(req.params.publishId ?? "").slice(0, 16)}`,
        handler: (req, res) => refuse(req, res, 429, "DATA_RATE_LIMITED"),
    });

    async function requireSiteHost(req: Request, res: Response, next: NextFunction) {
        try {
            if (!(await deps.isSiteHost(req, String(req.params.publishId ?? "")))) {
                refuse(req, res, 403, "DATA_SITE_HOST_REFUSED");
                return;
            }
            next();
        } catch {
            refuse(req, res, 503, "DATA_UNAVAILABLE");
        }
    }

    async function handle(req: Request, res: Response) {
        try {
            const result = await deps.read.execute({
                publishId: String(req.params.publishId),
                collectionId: String(req.params.collectionId),
                ...(req.params.key !== undefined ? { key: String(req.params.key) } : {}),
                query: parseSiteDataQueryString(req.query as Record<string, unknown>),
            });
            if (result.outcome === "refused") {
                refuse(req, res, result.status, result.code);
                return;
            }
            res.status(200).setHeader("Cache-Control", "no-store").json(result.body);
        } catch (error) {
            console.error("[site-data] read failed", {
                publishId: String(req.params.publishId).slice(0, 16),
                collectionId: String(req.params.collectionId).slice(0, 32),
                error: error instanceof Error ? error.name : "unknown",
            });
            refuse(req, res, 503, "DATA_UNAVAILABLE");
        }
    }

    router.get("/:publishId/_pf/data/:collectionId", perIp, perSite, requireSiteHost, handle);
    router.get("/:publishId/_pf/data/:collectionId/:key", perIp, perSite, requireSiteHost, handle);
    return router;
}
