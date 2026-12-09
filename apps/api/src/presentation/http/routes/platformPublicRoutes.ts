import { Router } from "express";
import type { PlatformIndexingDto } from "@andy-code-cat/contracts";
import { resolvePlatformSeoSettings } from "../../../application/seo/platformSeoSettings";
import type { PlatformConfigRepository } from "../../../domain/repositories/PlatformConfigRepository";
import { MongoPlatformConfigRepository } from "../../../infra/repositories/MongoPlatformConfigRepository";

/**
 * Public, unauthenticated platform facts the web server needs before any user is known.
 *
 * GET /v1/platform/indexing — whether this installation may be indexed (PlatformConfig.seo.indexing,
 * SEO_PUBLISHED_SITES.md). The web server reads it to answer the app's own robots.txt and to add
 * `X-Robots-Tag: noindex, nofollow` to the app's pages on a staging instance. It exposes one
 * boolean that any crawler can already infer from the answers.
 */
export function createPlatformPublicRoutes(configRepository: Pick<PlatformConfigRepository, "get"> = new MongoPlatformConfigRepository()): Router {
    const router = Router();

    router.get("/platform/indexing", async (_req, res, next) => {
        try {
            const body: PlatformIndexingDto = { indexing: resolvePlatformSeoSettings(await configRepository.get()).indexing };
            res.setHeader("Cache-Control", "public, max-age=60");
            res.json(body);
        } catch (error) {
            next(error);
        }
    });

    return router;
}
