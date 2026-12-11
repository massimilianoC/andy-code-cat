import cors from "cors";
import express from "express";
import helmet from "helmet";
import { KIOSK_GUEST_TICKET_HEADER } from "@andy-code-cat/contracts";
import { env } from "./config";
import { accessLog } from "./presentation/http/middlewares/accessLog";
import { createHealthRoutes } from "./presentation/http/routes/healthRoutes";
import { createPlatformPublicRoutes } from "./presentation/http/routes/platformPublicRoutes";
import { createAuthRoutes } from "./presentation/http/routes/authRoutes";
import { createProjectRoutes } from "./presentation/http/routes/projectRoutes";
import { createConversationRoutes } from "./presentation/http/routes/conversationRoutes";
import { createLlmRoutes } from "./presentation/http/routes/llmRoutes";
import { createPreviewSnapshotRoutes } from "./presentation/http/routes/previewSnapshotRoutes";
import { createProjectAssetRoutes } from "./presentation/http/routes/projectAssetRoutes";
import { createExportRoutes } from "./presentation/http/routes/exportRoutes";
import { createGenerationWorkspaceRoutes } from "./presentation/http/routes/generationWorkspaceRoutes";
import { createWysiwygRoutes } from "./presentation/http/routes/wysiwygRoutes";
import { createExecutionLogRoutes } from "./presentation/http/routes/executionLogRoutes";
import { createPublishRoutes } from "./presentation/http/routes/publishRoutes";
import { createPublicMediaRoutes } from "./presentation/http/routes/publicMediaRoutes";
import { createUserProfileRoutes } from "./presentation/http/routes/userProfileRoutes";
import { createPresetRoutes } from "./presentation/http/routes/presetRoutes";
import { errorHandler } from "./presentation/http/middlewares/errorHandler";
import { createAdminRoutes } from "./presentation/http/routes/adminRoutes";
import { createMyUsageRoutes } from "./presentation/http/routes/myUsageRoutes";
import { createAccountRoutes } from "./presentation/http/routes/accountRoutes";
import { createCostStatementRoutes } from "./presentation/http/routes/costStatementRoutes";
import { createPipelineRoutes } from "./presentation/http/routes/pipelineRoutes";
import { createPipelineRunRoutes } from "./presentation/http/routes/pipelineRunRoutes";
import { createWorkSessionRoutes } from "./presentation/http/routes/workSessionRoutes";
import { createCostRoutes } from "./presentation/http/routes/costRoutes";
import { createVibecoreRoutes } from "./presentation/http/routes/vibecoreRoutes";
import { createNotificationRoutes } from "./presentation/http/routes/notificationRoutes";
import { createBackgroundRunRoutes } from "./presentation/http/routes/backgroundRunRoutes";
import { createLeaderboardRoutes } from "./presentation/http/routes/leaderboardRoutes";
import { createArcadeSaveRoutes } from "./presentation/http/routes/arcadeSaveRoutes";
import { createKioskPublicRoutes, createKioskRoutes } from "./presentation/http/routes/kioskRoutes";
import { createKioskBeaconRoutes } from "./presentation/http/routes/kioskBeaconRoutes";
import { createProjectDataRoutes } from "./presentation/http/routes/projectDataRoutes";
import { createProjectRecordsRoutes } from "./presentation/http/routes/projectRecordsRoutes";
import { createSiteDataRoutes } from "./presentation/http/routes/siteDataRoutes";
import { createProjectSeoRoutes } from "./presentation/http/routes/projectSeoRoutes";
import { createDidacticRoutes } from "./presentation/http/routes/didacticRoutes";
import { createFormServiceRoutes } from "./presentation/http/routes/formServiceRoutes";
import { createRecoveryRoutes } from "./presentation/http/routes/recoveryRoutes";

export function createApp() {
    const app = express();

    // Trust the reverse proxies in front of the API so req.ip is the real client IP. One hop is the
    // stack's own nginx; a host with another proxy in front (Caddy, Traefik, a load balancer) needs
    // TRUST_PROXY_HOPS=2, or every visitor shares that proxy's IP and per-IP rate limits (form
    // submissions, auth) become one limit for everyone.
    app.set("trust proxy", env.TRUST_PROXY_HOPS);

    // Restrict CORS to the configured origin(s); default is "*" for local dev.
    // Keep requests without Origin (health checks, curl, server-side probes) allowed.
    const allowedOrigins = env.CORS_ORIGIN === "*"
        ? "*"
        : env.CORS_ORIGIN.split(",").map(o => o.trim()).filter(Boolean);

    const corsOptions: cors.CorsOptions = {
        origin: (origin, callback) => {
            if (!origin || allowedOrigins === "*" || allowedOrigins.includes(origin)) {
                callback(null, true);
                return;
            }
            callback(null, false);
        },
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "x-project-id", KIOSK_GUEST_TICKET_HEADER],
        optionsSuccessStatus: 204,
    };

    app.use(helmet());
    app.use(cors(corsOptions));
    app.options("*", cors(corsOptions));
    // morgan's formats with credential query parameters blanked; no header but Referer and UA printed.
    app.use(accessLog(env.NODE_ENV === "production"));

    // Publish routes are created up-front so the PUBLIC check-slug router can be
    // mounted before any router that applies a global authMiddleware. The auth-protected
    // apiRouter and the static /p router are mounted later, at their normal positions.
    const { apiRouter: publishApi, staticRouter: publishStatic, publicRouter: publishPublic, siteRouter: publishSites, formSubmitRouter: publishFormSubmit, siteDataRouter: publishSiteData, siteEventsRouter: publishSiteEvents, siteHostGate } = createPublishRoutes();

    // A site's own subdomain reaches only that site's pages, /health, public media and its form
    // submit — never /v1 (createPublishRoutes, "A site's own subdomain").
    app.use(siteHostGate);

    // Public capture submit (POST /p/:publishId/_pf/forms/:formId/submit). Before the global JSON
    // parser so its own 16 KB body limit applies, not the 8 MB one (docs/specs/FORMS_CAPTURE.md).
    app.use("/p", publishFormSubmit);
    // Public read of a published site's records (GET /p/:publishId/_pf/data/:collectionId[/:key], D3b).
    app.use("/p", publishSiteData);
    // Runtime statistics beacons of published sites (POST /p/:publishId/_pf/events, A1b/A2);
    // before the JSON parser: a beacon is text/plain, 2 KB at most.
    app.use("/p", publishSiteEvents);
    // Kiosks, public part (GET a shelf, an item's scores; POST a guest's score — KIOSK_MODE.md §5):
    // before the JSON parser so the score route's 2 KB limit applies, and before every router that
    // applies authMiddleware to all of /v1.
    app.use("/v1", createKioskPublicRoutes());
    // The kiosk page's analytics beacon (visits, plays): text body, same anonymous counters as sites.
    app.use("/v1", createKioskBeaconRoutes());

    app.use(express.json({ limit: "8mb" }));

    app.use("/", createHealthRoutes());
    // Public platform facts for the web server (GET /v1/platform/indexing) — before every auth router.
    app.use("/v1", createPlatformPublicRoutes());
    app.use("/v1/auth", createAuthRoutes());
    // Presets catalog — public, no auth (must be before any router that applies authMiddleware)
    app.use("/v1", createPresetRoutes());
    // Public slug availability check — no auth. MUST be before the auth-applying routers
    // below, otherwise their router.use(authMiddleware) intercepts it with a 401.
    app.use("/v1", publishPublic);
    // User profile + style tags (public /v1/style-tags must come before route groups
    // that apply global authMiddleware, otherwise the public route is blocked)
    app.use("/v1", createUserProfileRoutes());
    app.use("/v1", createMyUsageRoutes());
    app.use("/v1", createAccountRoutes());
    // Monthly cost statements: own guards per route (account routes and superadmin routes).
    app.use("/v1", createCostStatementRoutes());
    app.use("/v1", createProjectRoutes());
    app.use("/v1", createFormServiceRoutes());
    app.use("/v1", createConversationRoutes());
    app.use("/v1", createLlmRoutes());
    app.use("/v1", createPreviewSnapshotRoutes());
    app.use("/v1", createProjectAssetRoutes());
    app.use("/v1", createExportRoutes());
    app.use("/v1", createGenerationWorkspaceRoutes());
    app.use("/v1", createPipelineRoutes());
    app.use("/v1", createRecoveryRoutes());
    app.use("/v1", createPipelineRunRoutes());
    app.use("/v1", createWorkSessionRoutes());
    app.use("/v1", createWysiwygRoutes());
    app.use("/v1", createExecutionLogRoutes());
    app.use("/v1", createCostRoutes());
    app.use("/v1", createVibecoreRoutes());
    app.use("/v1", createNotificationRoutes());
    app.use("/v1", createBackgroundRunRoutes());
    app.use("/v1", createLeaderboardRoutes());
    app.use("/v1", createArcadeSaveRoutes());
    app.use("/v1", createKioskRoutes());
    app.use("/v1", createProjectDataRoutes());
    app.use("/v1", createProjectRecordsRoutes());
    app.use("/v1", createSiteDataRoutes());
    app.use("/v1", createProjectSeoRoutes());
    app.use("/v1", createDidacticRoutes());

    // Public media serving must be mounted before publish static routes.
    // Otherwise /p/media/:assetId is swallowed by /p/:publishId/:file.
    app.use("/p", createPublicMediaRoutes());

    // Publish: API routes (auth-protected) + static serving (public).
    // publishPublic (check-slug) was already mounted above, before the auth routers.
    app.use("/v1", publishApi);
    app.use("/p", publishStatic);

    // Super admin routes — auth + requireSuperAdmin guard applied inside the router
    app.use("/v1", createAdminRoutes());

    // Published sites by custom slug: /{slug}/. Last, so it can never shadow a platform route;
    // reserved root segments (RESERVED_ROOT_SEGMENTS) are passed through untouched.
    app.use(publishSites);

    app.use(errorHandler);

    return app;
}
