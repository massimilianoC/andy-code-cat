import { accessibilityPlatformSchema, type AccessibilityPlatformSettings } from "./accessibility";
import { costStatementSettingsSchema, type CostStatementSettings } from "./costStatement";
import { platformBillingSettingsSchema, type PlatformBillingSettingsDto } from "./credits";
import { emailSendingSettingsSchema, type EmailSendingSettingsDto } from "./emailLog";
import { z } from "zod";
import { PUBLISH_URL_MODES, type PublishUrlMode } from "./publish";
import { platformSeoSettingsSchema, type PlatformSeoSettings } from "./siteSeo";

// ── Plan & limits ─────────────────────────────────────────────────────────────

export const userPlanSchema = z.enum(["free", "pro", "enterprise", "unlimited"]);
export type UserPlan = z.infer<typeof userPlanSchema>;

export const userLimitsSchema = z.object({
    maxProjects: z.number().int().min(-1).default(-1),
    maxMonthlyTokensK: z.number().int().min(-1).default(-1),
    maxStorageMb: z.number().int().min(-1).default(-1),
    maxPublishedSites: z.number().int().min(-1).default(-1),
    plan: userPlanSchema.default("unlimited"),
    planExpiresAt: z.coerce.date().optional(),
});
export type UserLimitsInput = z.infer<typeof userLimitsSchema>;

export const setUserLimitsSchema = userLimitsSchema.partial();
export type SetUserLimitsInput = z.infer<typeof setUserLimitsSchema>;

// ── Platform config ───────────────────────────────────────────────────────────

const promptTaskSettingSchema = z.object({
    enabled: z.boolean().default(true),
    provider: z.string().min(1).max(80).default("siliconflow"),
    model: z.string().min(1).max(200).default("MiniMaxAI/MiniMax-M3"),
    temperature: z.number().min(0).max(2).default(0.7),
    maxCompletionTokens: z.number().int().min(64).max(32000).default(1200),
    systemTemplate: z.string().max(20000).default(""),
    /** sha256:<16 hex chars> of the platform default text this override was saved against — used to detect a stale override when the platform default later changes. */
    systemTemplateBaselineHash: z.string().max(80).optional(),
});

const mediaStockProviderSchema = z.enum(["pexels", "pixabay", "unsplash", "loremflickr", "picsum"]);

const mediaProviderPolicySchema = z.object({
    stockImage: z.object({
        primaryProvider: mediaStockProviderSchema.default("pexels"),
        fallbackEnabled: z.boolean().default(true),
        fallbackProviders: z.array(mediaStockProviderSchema).max(5).default(["pixabay", "unsplash", "loremflickr"]),
        allowPicsumFallback: z.boolean().default(true),
        strictPersistence: z.boolean().optional(),
    }).partial().optional(),
}).partial();

/**
 * A bare hostname a wildcard `*.{domain}` can sit under: no scheme, port, path or localhost.
 * Subdomain mode is meaningless without one, so the setting cannot be saved without it.
 */
export const PUBLIC_SITES_DOMAIN_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

/**
 * Normalises a sites origin to `scheme://host[:port]` (no path, no trailing slash), or returns null
 * when it is not one. Empty input is allowed by the schema and means "not configured".
 */
export function normalizeSitesOrigin(raw: string): string | null {
    try {
        const url = new URL(raw);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        if (url.username || url.password || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return null;
        return url.origin;
    } catch {
        return null;
    }
}

export const publicSitesConfigSchema = z.object({
    urlMode: z.enum(PUBLISH_URL_MODES),
    publicDomain: z.string().trim().toLowerCase().max(253).default(""),
    /**
     * Subdomain mode: the port of the site addresses when it is not 443, e.g. 8443 for
     * `https://my-site.example.com:8443`. Absent: the standard port.
     */
    publicPort: z.coerce.number().int().min(1).max(65535).optional(),
    /**
     * Subdomain mode: labels whose address is `https://{label}.{publicDomain}` without the port —
     * a short link kept by the DNS/hosting side (e.g. a redirect on port 443 to the site's path
     * address) because the name does not reach this server. Every other site uses the port.
     */
    shortLinkLabels: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "A label is one DNS label")).max(1000).optional(),
    /**
     * Subdomain mode: names the DNS/hosting side uses for something else (app landing, mail,
     * service records). A site whose slug is one of them is addressed by its publishId instead.
     */
    reservedLabels: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "A label is one DNS label")).max(200).optional(),
    /**
     * The origin that serves published sites by path, e.g. https://sites.example.com. In path
     * mode it gives the address of every site; in subdomain mode it is the beta address shown
     * next to the subdomain one (PROJECT_DATA_STORE.md §10.1). It must
     * differ from the app's origin — sites run user code, and on the app's origin that code could
     * read the app's session (tokens live in localStorage). Requests for a site on the app origin
     * are redirected here. Empty: sites are addressed on the API origin.
     */
    sitesOrigin: z.string().trim().max(2048).default("")
        .transform((value, ctx) => {
            if (!value) return "";
            const origin = normalizeSitesOrigin(value);
            if (!origin) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Sites origin must be scheme://host[:port], e.g. https://sites.example.com" });
                return z.NEVER;
            }
            return origin;
        }),
}).superRefine((value, ctx) => {
    if (value.urlMode !== "subdomain") return;
    const domain = value.publicDomain;
    if (!PUBLIC_SITES_DOMAIN_RE.test(domain) || domain === "localhost" || domain.endsWith(".localhost")) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["publicDomain"],
            message: "Subdomain mode needs a bare public domain (e.g. example.com) with wildcard DNS and certificate",
        });
    }
});

export interface PublicSitesConfigDto {
    urlMode: PublishUrlMode;
    publicDomain: string;
    publicPort?: number;
    /** Subdomain mode: labels addressed without the port (short links kept on the hosting side). */
    shortLinkLabels?: string[];
    /** Subdomain mode: names used by the hosting side; a site with such a slug is addressed by its publishId. */
    reservedLabels?: string[];
    /** Origin serving published sites by path ("" = the API origin); in subdomain mode, the beta address. */
    sitesOrigin: string;
}

/**
 * Background runs (docs/specs/BACKGROUND_RUNS.md §6.3): how many runs a user may have in flight,
 * how many the worker executes at once on the whole installation, and what one run may spend.
 * Stored in PlatformConfig; until saved, the BACKGROUND_RUN_* environment values apply.
 */
export const backgroundRunLimitsSchema = z.object({
    maxPerUser: z.number().int().min(1).max(20),
    poolSize: z.number().int().min(1).max(16),
    maxCostEur: z.number().positive().max(50),
}).strict();

export type BackgroundRunLimits = z.infer<typeof backgroundRunLimitsSchema>;

export interface BackgroundRunLimitsDto extends BackgroundRunLimits {
    /** "config" once a superadmin saved them, "environment" while the deployment defaults apply. */
    source: "config" | "environment";
}

export const setPlatformConfigSchema = z.object({
    publicSites: publicSitesConfigSchema.optional(),
    backgroundRuns: backgroundRunLimitsSchema.partial().strict().optional(),
    /** Optional accessibility layer and visitor companion (ACCESSIBILITY_LAYER_SPEC.md); merged field by field. */
    accessibility: accessibilityPlatformSchema.partial().strict().optional(),
    /** Monthly cost statements (MONTHLY_BILLING_SPEC.md B1): e-mail on close, off until a superadmin turns it on. */
    costStatements: costStatementSettingsSchema.partial().strict().optional(),
    /** Service credits (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4): the default spend mode of accounts without a record. */
    billing: platformBillingSettingsSchema.partial().strict().optional(),
    /** Outgoing e-mail (PROJECT_HUB_SPEC.md §6.1): daily cap; 0 = the default (DEFAULT_EMAIL_DAILY_CAP). */
    email: emailSendingSettingsSchema.partial().strict().optional(),
    /** Installation-wide indexing (SEO_PUBLISHED_SITES.md): false = nothing on this instance is indexed (staging). */
    seo: platformSeoSettingsSchema.partial().strict().optional(),
    registrationOpen: z.boolean().optional(),
    emailVerificationRequired: z.boolean().optional(),
    defaultUserLimits: setUserLimitsSchema.optional(),
    mediaProviderPolicy: mediaProviderPolicySchema.optional(),
    governanceByProduct: z.record(z.string().min(1), z.object({
        promptTemplates: z.object({
            generationSystem: z.string().max(20000).default(""),
            focusedEditSystem: z.string().max(20000).default(""),
            reviewSystem: z.string().max(20000).default(""),
        }).partial().optional(),
        promptTaskSettings: z.record(z.string().min(1), promptTaskSettingSchema.partial()).optional(),
        injections: z.object({
            headHtml: z.string().max(40000).default(""),
            headerHtml: z.string().max(40000).default(""),
            footerHtml: z.string().max(40000).default(""),
            scriptInHead: z.string().max(40000).default(""),
            scriptBeforeBodyClose: z.string().max(40000).default(""),
            globalCss: z.string().max(40000).default(""),
            googleTagManagerId: z.string().max(128).default(""),
            googleAnalyticsId: z.string().max(128).default(""),
            matomoSiteId: z.string().max(128).default(""),
            matomoUrl: z.string().max(2048).default(""),
        }).partial().optional(),
        /** Cookie banner config. Keys in `texts` are IETF locale codes (e.g. "en", "it"). */
        cookieBanner: z.object({
            enabled: z.boolean().default(false),
            position: z.enum(["bottom", "top", "bottom-left", "bottom-right"]).default("bottom"),
            texts: z.record(
                z.string().min(2).max(10),
                z.object({
                    message: z.string().max(2000).default(""),
                    acceptLabel: z.string().max(100).default(""),
                    rejectLabel: z.string().max(100).default(""),
                }),
            ).default({}),
        }).partial().optional(),
        /**
         * Multilingual legal pages. Keys are IETF locale codes; values are URL or inline HTML.
         * URL takes precedence when both are supplied; HTML acts as a fallback in-platform page.
         */
        legal: z.object({
            privacyPolicyUrls: z.record(z.string().min(2).max(10), z.string().max(2048)).default({}),
            cookiePolicyUrls: z.record(z.string().min(2).max(10), z.string().max(2048)).default({}),
            privacyPolicyHtml: z.record(z.string().min(2).max(10), z.string().max(100000)).default({}),
            cookiePolicyHtml: z.record(z.string().min(2).max(10), z.string().max(100000)).default({}),
        }).partial().optional(),
        nginx: z.object({
            cacheTtlSeconds: z.number().int().min(0).max(86400).default(300),
            clientMaxBodySizeMb: z.number().int().min(1).max(1024).default(20),
            extraServerDirectives: z.string().max(40000).default(""),
        }).partial().optional(),
    }).default({})).optional(),
});
export type SetPlatformConfigInput = z.infer<typeof setPlatformConfigSchema>;

export const adminLlmModelPatchSchema = z.object({
    displayName: z.string().min(1).max(120).optional(),
    description: z.string().max(1000).optional(),
    role: z.enum([
        "coding",
        "coding_fast",
        "dialogue",
        "dialogue_fast",
        "vision",
        "vision_fast",
        "quality_check",
        "image_gen",
        "image_gen_fast",
        "embeddings",
    ]).optional(),
    capabilities: z.array(z.enum(["chat", "vision", "image_generation", "video_generation", "tools", "embeddings"])).max(10).optional(),
    isDefault: z.boolean().optional(),
    isFallback: z.boolean().optional(),
    isActive: z.boolean().optional(),
    promptTemplate: z.string().max(20000).optional(),
    focusPromptTemplate: z.string().max(20000).optional(),
    priceInputUsdPerM: z.number().min(0).optional(),
    priceOutputUsdPerM: z.number().min(0).optional(),
    baseUrl: z.string().max(2048).optional(),
    apiType: z.enum(["openai-compatible", "anthropic-compatible", "custom"]).optional(),
    authType: z.enum(["api-key", "bearer", "none"]).optional(),
    providerActive: z.boolean().optional(),
});
export type AdminLlmModelPatchInput = z.infer<typeof adminLlmModelPatchSchema>;

/**
 * Turn a set of models on or off in one request.
 *
 * A batch rather than a per-model call because the operator's unit is a batch: "activate this
 * whole author", "turn this provider off". Sending one request per model turns a single decision
 * into hundreds of writes that can half-fail, leaving a catalog nobody chose.
 *
 * The cap is deliberately generous — a large provider listing is exactly the case this exists for.
 */
export const adminLlmModelActivationSchema = z.object({
    modelIds: z.array(z.string().min(1).max(200)).min(1).max(1000),
    isActive: z.boolean(),
});

export type AdminLlmModelActivationInput = z.infer<typeof adminLlmModelActivationSchema>;

export const adminSeedLlmRegistrySchema = z.object({
    providers: z.array(z.string().min(1).max(80)).max(10).optional(),
});
export type AdminSeedLlmRegistryInput = z.infer<typeof adminSeedLlmRegistrySchema>;

const presetPageModelSchema = z.enum(["single_page", "multi_page", "slide_deck", "print_a4"]);
const presetSectionModelSchema = z.enum(["scroll", "paginated", "masonry", "stepped_form"]);
const presetViewportModelSchema = z.enum(["document_scroll", "fullscreen_app", "slide_deck", "print"]);

export const adminPresetRecommendedModelSchema = z.object({
    provider: z.string().min(1).max(80),
    modelId: z.string().min(1).max(200),
    label: z.string().max(120).optional(),
});

/**
 * Filters of GET /v1/admin/projects. Each one is a plain string: Express's query parser would
 * otherwise hand objects such as `?presetId[$ne]=` straight to the database filter.
 */
export const adminProjectListFiltersSchema = z.object({
    search: z.string().trim().max(200).optional(),
    ownerId: z.string().regex(/^[a-f0-9]{24}$/i, "ownerId must be a 24-character hex id").optional(),
    presetId: z.string().trim().min(1).max(120).optional(),
});
export type AdminProjectListFilters = z.infer<typeof adminProjectListFiltersSchema>;

export const adminProjectPresetPatchSchema = z.object({
    label: z.string().min(1).max(120).optional(),
    labelIt: z.string().min(1).max(120).optional(),
    labelEn: z.string().min(1).max(120).optional(),
    hint: z.string().max(240).optional(),
    icon: z.string().max(80).optional(),
    category: z.string().min(1).max(80).optional(),
    categoryLabel: z.string().max(120).optional(),
    categoryHint: z.string().max(120).optional(),
    tags: z.array(z.string().min(1).max(80)).max(20).optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
    scope: z.enum(["global", "user", "project"]).optional(),
    status: z.enum(["draft", "pending_review", "published", "archived"]).optional(),
    ownerUserId: z.string().max(120).optional(),
    recommendedModel: adminPresetRecommendedModelSchema.optional(),
    outputSpec: z.object({
        pageModel: presetPageModelSchema.optional(),
        sectionModel: presetSectionModelSchema.optional(),
        viewportModel: presetViewportModelSchema.optional(),
        recommendedPageCount: z.number().int().min(1).max(100).optional(),
        aspectRatio: z.enum(["16:9", "4:3", "A4_portrait", "A4_landscape", "free"]).optional(),
        cssConstraints: z.string().max(40000).optional(),
        printReady: z.boolean().optional(),
        systemPromptModule: z.string().max(40000).optional(),
    }).optional(),
    defaultTags: z.object({
        visualTags: z.array(z.string().min(1).max(80)).max(20).optional(),
        paletteTags: z.array(z.string().min(1).max(80)).max(20).optional(),
        typographyTags: z.array(z.string().min(1).max(80)).max(20).optional(),
        layoutTags: z.array(z.string().min(1).max(80)).max(20).optional(),
        toneTags: z.array(z.string().min(1).max(80)).max(20).optional(),
        featureTags: z.array(z.string().min(1).max(80)).max(20).optional(),
        audienceTags: z.array(z.string().min(1).max(80)).max(20).optional(),
        sectorTags: z.array(z.string().min(1).max(80)).max(20).optional(),
    }).optional(),
    briefTemplate: z.string().max(20000).optional(),
    styleTemplate: z.string().max(20000).optional(),
    briefGuideQuestions: z.array(z.string().min(1).max(240)).max(8).optional(),
});
export type AdminProjectPresetPatchInput = z.infer<typeof adminProjectPresetPatchSchema>;

export const adminSeedPresetRegistrySchema = z.object({
    resetToDefaults: z.boolean().optional(),
});
export type AdminSeedPresetRegistryInput = z.infer<typeof adminSeedPresetRegistrySchema>;

export const adminDraftProjectTemplateSchema = z.object({
    instructions: z.string().min(1).max(12000),
    category: z.string().max(80).optional(),
    labelHint: z.string().max(120).optional(),
    existingDraft: z.object({
        label: z.string().max(120).optional(),
        labelIt: z.string().max(120).optional(),
        labelEn: z.string().max(120).optional(),
        hint: z.string().max(240).optional(),
        category: z.string().max(80).optional(),
        tags: z.array(z.string().min(1).max(80)).max(20).optional(),
        briefTemplate: z.string().max(20000).optional(),
        styleTemplate: z.string().max(20000).optional(),
        outputSpec: z.object({
            pageModel: presetPageModelSchema.optional(),
            sectionModel: presetSectionModelSchema.optional(),
            viewportModel: presetViewportModelSchema.optional(),
            recommendedPageCount: z.number().int().min(1).max(100).optional(),
            aspectRatio: z.enum(["16:9", "4:3", "A4_portrait", "A4_landscape", "free"]).optional(),
            printReady: z.boolean().optional(),
            cssConstraints: z.string().max(40000).optional(),
            systemPromptModule: z.string().max(40000).optional(),
        }).partial().optional(),
    }).partial().optional(),
});
export type AdminDraftProjectTemplateInput = z.infer<typeof adminDraftProjectTemplateSchema>;

// ── User management ───────────────────────────────────────────────────────────

export const adminUserRoleSchema = z.enum(["user", "admin", "superadmin"]);

export const adminCreateUserSchema = z.object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    firstName: z.string().max(100).optional(),
    lastName: z.string().max(100).optional(),
    roles: z.array(adminUserRoleSchema).min(1).default(["user"]),
    emailVerified: z.boolean().default(true),
    limits: userLimitsSchema.optional(),
});
export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;

export const setUserRolesSchema = z.object({
    roles: z.array(adminUserRoleSchema).min(1),
});
export type SetUserRolesInput = z.infer<typeof setUserRolesSchema>;

export const blockUserSchema = z.object({
    blocked: z.boolean(),
});
export type BlockUserInput = z.infer<typeof blockUserSchema>;

export const adminUpdateUserProfileSchema = z.object({
    email: z.string().email().optional(),
    firstName: z.string().max(100).nullable().optional(),
    lastName: z.string().max(100).nullable().optional(),
    emailVerified: z.boolean().optional(),
});
export type AdminUpdateUserProfileInput = z.infer<typeof adminUpdateUserProfileSchema>;

export const adminResetUserPasswordSchema = z.object({
    newPassword: z.string().min(8).max(128),
    requireChangeOnNextLogin: z.boolean().default(true),
});
export type AdminResetUserPasswordInput = z.infer<typeof adminResetUserPasswordSchema>;

export const adminSetPasswordResetRequiredSchema = z.object({
    required: z.boolean(),
});
export type AdminSetPasswordResetRequiredInput = z.infer<typeof adminSetPasswordResetRequiredSchema>;

export const listUsersQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().optional(),
    role: adminUserRoleSchema.optional(),
    isBlocked: z.enum(["true", "false"]).optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

// ── Publication control ───────────────────────────────────────────────────────

export const adminBlockDeploymentSchema = z.object({
    blocked: z.boolean(),
});
export type AdminBlockDeploymentInput = z.infer<typeof adminBlockDeploymentSchema>;

export const adminSetSlugSchema = z.object({
    customSlug: z.string()
        .min(2)
        .max(63)
        .regex(/^[a-z0-9-]+$/, "Only lowercase letters, numbers and hyphens allowed")
        .nullable(),
});
export type AdminSetSlugInput = z.infer<typeof adminSetSlugSchema>;

// ── DTOs returned by admin endpoints ─────────────────────────────────────────

export interface AdminUserDto {
    id: string;
    email: string;
    firstName?: string;
    lastName?: string;
    emailVerified: boolean;
    isBlocked: boolean;
    roles: string[];
    limits?: {
        maxProjects: number;
        maxMonthlyTokensK: number;
        maxStorageMb: number;
        maxPublishedSites: number;
        plan: string;
        planExpiresAt?: string;
    };
    createdAt: string;
}

export interface PlatformStatsDto {
    totalUsers: number;
    blockedUsers: number;
    totalProjects: number;
    totalLiveDeployments: number;
    usersByRole: Record<string, number>;
}

export interface PlatformConfigDto {
    publicSites: PublicSitesConfigDto;
    registrationOpen: boolean;
    emailVerificationRequired: boolean;
    defaultUserLimits: {
        maxProjects: number;
        maxMonthlyTokensK: number;
        maxStorageMb: number;
        maxPublishedSites: number;
        plan: string;
        planExpiresAt?: string;
    };
    governanceByProduct?: Record<string, {
        promptTemplates: {
            generationSystem: string;
            focusedEditSystem: string;
            reviewSystem: string;
        };
        promptTaskSettings?: Record<string, {
            enabled: boolean;
            provider: string;
            model: string;
            temperature: number;
            maxCompletionTokens: number;
            systemTemplate: string;
            systemTemplateBaselineHash?: string;
        }>;
        injections: {
            headHtml: string;
            headerHtml: string;
            footerHtml: string;
            scriptInHead: string;
            scriptBeforeBodyClose: string;
            globalCss: string;
            googleTagManagerId: string;
            googleAnalyticsId: string;
            matomoSiteId: string;
            matomoUrl: string;
        };
        cookieBanner?: {
            enabled: boolean;
            position: "bottom" | "top" | "bottom-left" | "bottom-right";
            texts: Record<string, { message: string; acceptLabel: string; rejectLabel: string }>;
        };
        legal?: {
            privacyPolicyUrls: Record<string, string>;
            cookiePolicyUrls: Record<string, string>;
            privacyPolicyHtml: Record<string, string>;
            cookiePolicyHtml: Record<string, string>;
        };
        nginx: {
            cacheTtlSeconds: number;
            clientMaxBodySizeMb: number;
            extraServerDirectives: string;
        };
    }>;
    updatedAt: string;
    updatedByUserId?: string;
    backgroundRuns: BackgroundRunLimitsDto;
    accessibility: AccessibilityPlatformSettings;
    costStatements: CostStatementSettings;
    billing: PlatformBillingSettingsDto;
    /** Effective outgoing e-mail settings (the default cap while none is saved). */
    email: EmailSendingSettingsDto;
    /** Effective installation-wide indexing (`indexing: true` while none is saved). */
    seo: PlatformSeoSettings;
    mediaProviderPolicy?: {
        stockImage: {
            primaryProvider: "pexels" | "pixabay" | "unsplash" | "loremflickr" | "picsum";
            fallbackEnabled: boolean;
            fallbackProviders: Array<"pexels" | "pixabay" | "unsplash" | "loremflickr" | "picsum">;
            allowPicsumFallback: boolean;
            strictPersistence?: boolean;
        };
    };
}

// ── Prompt task registry (governance SSOT) ──────────────────────────────────

export interface PromptSlotDescriptorDto {
    id: string;
    key: string;
    label: string;
    description: string;
    editableBy: string;
    store: string;
}

export interface PromptTaskDescriptorDto {
    key: string;
    label: string;
    group: string;
    operatorSlotId?: string;
    defaultText: string;
    defaultTextHash: string;
    slots: PromptSlotDescriptorDto[];
}

export interface AdminPromptRegistryDto {
    tasks: PromptTaskDescriptorDto[];
    policyDefaults: {
        attachmentPolicy: {
            maxAttachmentsPerPrompt: number;
            maxFileSizeBytes: number;
            maxTotalBytes: number;
            warningThresholdBytes: number;
        };
        documentContextPolicy: {
            maxAssetsPerPrompt: number;
            fallbackInlineExtractionMaxAssets: number;
        };
    };
}

export interface AdminDeploymentDto {
    id: string;
    publishId: string;
    customSlug?: string;
    projectId: string;
    userId: string;
    status: string;
    url: string;
    isAdminBlocked: boolean;
    adminBlockedAt?: string;
    createdAt: string;
    updatedAt: string;
}
