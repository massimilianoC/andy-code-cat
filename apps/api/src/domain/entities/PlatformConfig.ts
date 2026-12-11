import type { PlatformTermsSettings, PublishUrlMode } from "@andy-code-cat/contracts";
import type { UserLimits } from "./User";

export interface ProductPromptTemplates {
    generationSystem: string;
    focusedEditSystem: string;
    reviewSystem: string;
}

export interface PromptTaskSetting {
    enabled: boolean;
    provider: string;
    model: string;
    temperature: number;
    maxCompletionTokens: number;
    systemTemplate: string;
    /** sha256:<16 hex chars> of the platform default text this override was saved against — used to detect a stale override when the platform default later changes. */
    systemTemplateBaselineHash?: string;
}

export const DEFAULT_PROMPT_TASK_SETTINGS: Record<string, PromptTaskSetting> = {
    // optimize_user_prompt is a full creative-brief rewrite (see OptimizeUserPrompt.ts /
    // buildOptimizeUserPromptRequest) — the same kind of rich-output task as
    // zero_effort_optimize below, so it needs the same generous budget. The old 1200 ceiling
    // silently truncated the rewritten brief; see the stale-value repair guard in
    // resolvePromptTaskSettingFromConfig() below, which now also covers this task key.
    optimize_user_prompt: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.7,
        maxCompletionTokens: 32000,
        systemTemplate: "",
    },
    optimize_image_prompt: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.4,
        maxCompletionTokens: 700,
        systemTemplate: "",
    },
    suggest_image_direction: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.5,
        maxCompletionTokens: 500,
        systemTemplate: "",
    },
    draft_template_model: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.5,
        maxCompletionTokens: 1800,
        systemTemplate: "",
    },
    // Storage key FROZEN — live production Mongo key, renaming it orphans persisted operator
    // overrides and silently swaps this budget for an unrelated smaller default (no error
    // raised). Only the surrounding UI label ("Guided Mode") is rebranded, not this key.
    zero_effort_optimize: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.7,
        maxCompletionTokens: 32000,
        systemTemplate: "",
    },
    // Storage key FROZEN — see the zero_effort_optimize comment above.
    zero_effort_generate: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.5,
        maxCompletionTokens: 64000,
        systemTemplate: "",
    },
    // Document Context Layer (DCL) enrichment tasks
    enrich_document: {
        enabled: true,
        provider: "siliconflow",
        model: "Qwen/Qwen2.5-72B-Instruct",
        temperature: 0.1,
        maxCompletionTokens: 800,
        systemTemplate: "",
    },
    enrich_image: {
        enabled: true,
        provider: "siliconflow",
        model: "Qwen/Qwen3-VL-32B-Instruct",
        temperature: 0.1,
        maxCompletionTokens: 600,
        systemTemplate: "",
    },
    // VibeCore — Layer Φ: pre-run intent & format classifier
    vibe_intent_classify: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.0,
        // A ceiling, not a spend: the JSON is ~100 tokens, but a reasoning model thinks first.
        // VibeClassify floors it at 24k anyway (application/llm/zeroEffortBudget.ts).
        maxCompletionTokens: 24000,
        systemTemplate: "",
    },
    // VibeCore — Guided Mode LLM prefill (brief field extraction)
    // 2048 was below the ~2,100-5,800 token range a complete 19-field brief actually needs
    // (see VibePrefill.ts MIN_TOKENS/MAX_TOKENS comment for the char-budget arithmetic) —
    // the nine expressive fields, written last by design, were silently truncated away.
    vibe_intent_prefill: {
        enabled: true,
        provider: "siliconflow",
        // MiniMax-M3 does not honour this task's COMPLETENESS CONTRACT. Measured on the
        // local stack: it returns finish_reason=stop after 5,382 of 32,000 available
        // tokens with 5 of 17 fields filled — it is not running out of room, it is
        // stopping early. Kimi-K3 and Qwen3-32B both return all 17 on the same prompt.
        // The brief is the input to every later stage, so a default that fills a third
        // of it silently degrades the whole pipeline.
        model: "moonshotai/Kimi-K3",
        temperature: 0.3,
        maxCompletionTokens: 32000,
        systemTemplate: "",
    },
    // Vibe Mode — final generation step (workspace model when arriving from Vibe Mode expert path)
    vibe_mode_generate: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.5,
        maxCompletionTokens: 64000,
        systemTemplate: "",
    },
    // Project Mode — default model for standalone Workspace generation.
    // Storage key FROZEN ("god_mode_generate") — see the zero_effort_optimize comment above.
    god_mode_generate: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.5,
        maxCompletionTokens: 64000,
        systemTemplate: "",
    },
    didactic_knowledge_generate: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.4,
        maxCompletionTokens: 8000,
        systemTemplate: "",
    },
    didactic_ask: {
        enabled: true,
        provider: "siliconflow",
        model: "MiniMaxAI/MiniMax-M3",
        temperature: 0.3,
        maxCompletionTokens: 4000,
        systemTemplate: "",
    },
};

export interface ProductInjectionConfig {
    headHtml: string;
    headerHtml: string;
    footerHtml: string;
    scriptInHead: string;
    scriptBeforeBodyClose: string;
    /** Global CSS injected into the <head> of generated pages. */
    globalCss: string;
    googleTagManagerId: string;
    googleAnalyticsId: string;
    matomoSiteId: string;
    matomoUrl: string;
}

/** Cookie banner text for a single locale. */
export interface CookieBannerLocaleText {
    message: string;
    acceptLabel: string;
    rejectLabel: string;
}

/** Cookie banner display and content configuration. */
export interface ProductCookieBannerConfig {
    enabled: boolean;
    position: "bottom" | "top" | "bottom-left" | "bottom-right";
    /** Keys are IETF locale codes (e.g. "en", "it"). */
    texts: Record<string, CookieBannerLocaleText>;
}

/**
 * Multilingual legal page configuration.
 * Keys in each record are IETF locale codes (e.g. "en", "it").
 * URL takes precedence; HTML acts as a fallback in-platform page.
 */
export interface ProductLegalConfig {
    privacyPolicyUrls: Record<string, string>;
    cookiePolicyUrls: Record<string, string>;
    privacyPolicyHtml: Record<string, string>;
    cookiePolicyHtml: Record<string, string>;
}

export interface ProductNginxConfig {
    cacheTtlSeconds: number;
    clientMaxBodySizeMb: number;
    extraServerDirectives: string;
}

export interface ProductAttachmentPolicy {
    maxAttachmentsPerPrompt: number;
    maxFileSizeBytes: number;
    maxTotalBytes: number;
    warningThresholdBytes: number;
}

export interface ProductDocumentContextPolicy {
    maxAssetsPerPrompt: number;
    fallbackInlineExtractionMaxAssets: number;
}


export interface ProductGovernanceConfig {
    promptTemplates: ProductPromptTemplates;
    promptTaskSettings?: Record<string, PromptTaskSetting>;
    injections: ProductInjectionConfig;
    cookieBanner?: ProductCookieBannerConfig;
    legal?: ProductLegalConfig;
    nginx: ProductNginxConfig;
    attachmentPolicy?: Partial<ProductAttachmentPolicy>;
    documentContextPolicy?: Partial<ProductDocumentContextPolicy>;
}

/**
 * Per-resource-type cost policy override.
 * When set, these values override the global PlatformCostRates for the specified resource type.
 * Unset fields fall back to the global rates.
 */
export interface ResourceTypeCostPolicy {
    /** Percentage markup override (e.g. 0.15 = 15%). */
    markupPct?: number;
    /** Infrastructure cost percentage override (e.g. 0.05 = 5%). */
    infraPct?: number;
    /** Fixed fee in EUR added per transaction. */
    fixedFeeEur?: number;
    /** For LLM types: EUR per 1 000 tokens. */
    tokenRateEurPer1k?: number;
    /** For image / video types: EUR per generated asset. */
    assetRateEur?: number;
    /**
     * Retired (B5 audit B4): saved, never read by pricing. Versions stored before may still hold it;
     * the validation refuses it and a new version drops it (`domain/billing/RateCard.ts`).
     */
    useProviderCost?: boolean;
    /** Informational note (not used in cost computation). */
    note?: string;
}

/**
 * Live cost-rate overrides stored in platform config.
 * When present, these override the env-var defaults used by CostTransactionService.
 */
export interface PlatformCostRates {
    usdToEurRate: number;
    platformMarkupPct: number;
    infraCostPct: number;
    textEurPer1kTokens: number;
    imageEurPerAsset: number;
    videoEurPerAsset: number;
    computeEurPerMs: number;
    storageEurPerGbMonth: number;
    /** Per-resource-type policy overrides. Keys are ResourceType values (e.g. "llm.chat"). */
    perType?: Record<string, ResourceTypeCostPolicy>;
    updatedAt: Date;
    updatedByUserId?: string;
}

export type MediaStockProviderId = "pexels" | "pixabay" | "unsplash" | "loremflickr" | "picsum";

export interface MediaProviderPolicy {
    stockImage: {
        /** Superadmin-selected primary provider for stock image retrieval. */
        primaryProvider: MediaStockProviderId;
        /** When false, resolver fails after the primary provider instead of degrading. */
        fallbackEnabled: boolean;
        /** Ordered fallback providers used only when fallbackEnabled is true. */
        fallbackProviders: MediaStockProviderId[];
        /** Last-resort non-semantic placeholder provider. Kept explicit because it is lowest quality. */
        allowPicsumFallback: boolean;
        /** Overrides IMAGE_STOCK_PERSIST_STRICT for media resolution when set. */
        strictPersistence?: boolean;
    };
}

/**
 * Singleton platform-wide configuration document.
 * Stored in the `platform_config` collection under id "global".
 */
/**
 * How published sites are addressed — installation-level, one value for the whole platform.
 * See PUBLISH_URL_MODES in @andy-code-cat/contracts. `publicDomain` is only read in subdomain mode.
 */
export interface PublicSitesConfig {
    urlMode: PublishUrlMode;
    publicDomain: string;
    /** Subdomain mode: port of the site addresses when not 443. */
    publicPort?: number;
    /** Subdomain mode: labels addressed without the port (short links kept on the hosting side). */
    shortLinkLabels?: string[];
    /** Subdomain mode: names used by the hosting side; a site with such a slug is addressed by its publishId. */
    reservedLabels?: string[];
    /**
     * Origin serving published sites by path, scheme://host[:port]; "" = the API origin. In
     * subdomain mode it is the beta address of each site.
     */
    sitesOrigin: string;
}

export interface PlatformConfig {
    id: string;
    /** Absent on documents written before the setting existed; read through resolvePublicSitesConfig. */
    publicSites?: PublicSitesConfig;
    /** Background-run limits; read through resolveBackgroundRunLimits (absent fields: environment defaults). */
    backgroundRuns?: Partial<{ maxPerUser: number; poolSize: number; maxCostEur: number }>;
    /** Optional accessibility layer and companion; read through resolveAccessibilityPlatform (absent: off). */
    accessibility?: Partial<{ layerAvailable: boolean; companionAvailable: boolean; contrastTarget: "AA" | "AAA"; defaultOnNewProjects: boolean }>;
    /** Monthly cost statements; read through resolveCostStatementSettings (absent: e-mail off). */
    costStatements?: Partial<{ emailOnClose: boolean }>;
    /**
     * Service credits (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4): the spend mode of every account
     * without a record of its own. Absent or null: DEFAULT_SPEND_MODE from the environment, else unlimited.
     */
    billing?: Partial<{ defaultSpendMode: "unlimited" | "prepaid" | null }>;
    /** Outgoing e-mail; read through resolveEmailSendingSettings (absent or dailyCap 0: DEFAULT_EMAIL_DAILY_CAP). */
    email?: Partial<{ dailyCap: number }>;
    /** Installation-wide indexing; read through resolvePlatformSeoSettings (absent: indexing on). */
    seo?: Partial<{ indexing: boolean }>;
    /**
     * Platform terms acceptance at registration (SERVICE_PLANS_AND_PAYMENTS.md §2.7); read through
     * resolvePlatformTerms (absent or incomplete: not enforced). No admin switch yet: see the spec.
     */
    terms?: Partial<PlatformTermsSettings>;
    /** When false, the public POST /v1/auth/register endpoint returns 403. */
    registrationOpen: boolean;
    /** When true, newly registered users must verify their email before accessing the platform. */
    emailVerificationRequired: boolean;
    /** Default resource limits assigned to every new user at registration time. */
    defaultUserLimits: UserLimits;
    /** Per-product global runtime governance: templates, script/html injection and nginx knobs. */
    governanceByProduct?: Record<string, ProductGovernanceConfig>;
    updatedAt: Date;
    /** userId of the superadmin that last modified this config. */
    updatedByUserId?: string;
    /**
     * The rate table as it was before C1. Read once, to seed rate-card version 1, and never written
     * again: the rates live in `rate_card_versions` (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.2).
     */
    costRates?: PlatformCostRates;
    /** Superadmin media-provider policy for deterministic media orchestration. */
    mediaProviderPolicy?: MediaProviderPolicy;
    /** Feature flags — additive, never breaking. */
    features?: {
        /** Kill-switch for Didactic Mode. Defaults to true (enabled). */
        didacticMode?: boolean;
    };
}

export const DEFAULT_PRODUCT_ATTACHMENT_POLICY: ProductAttachmentPolicy = {
    maxAttachmentsPerPrompt: 12,
    maxFileSizeBytes: 20 * 1024 * 1024,
    maxTotalBytes: 50 * 1024 * 1024,
    warningThresholdBytes: 35 * 1024 * 1024,
};

export const DEFAULT_PRODUCT_DOCUMENT_CONTEXT_POLICY: ProductDocumentContextPolicy = {
    maxAssetsPerPrompt: 5,
    fallbackInlineExtractionMaxAssets: 3,
};

export function resolveAttachmentPolicyFromConfig(
    platformConfig: Pick<PlatformConfig, "governanceByProduct"> | null | undefined,
    productKey: string,
): ProductAttachmentPolicy {
    const governance = platformConfig?.governanceByProduct?.[productKey];
    const defaults = DEFAULT_PRODUCT_ATTACHMENT_POLICY;
    return {
        maxAttachmentsPerPrompt: governance?.attachmentPolicy?.maxAttachmentsPerPrompt ?? defaults.maxAttachmentsPerPrompt,
        maxFileSizeBytes: governance?.attachmentPolicy?.maxFileSizeBytes ?? defaults.maxFileSizeBytes,
        maxTotalBytes: governance?.attachmentPolicy?.maxTotalBytes ?? defaults.maxTotalBytes,
        warningThresholdBytes: governance?.attachmentPolicy?.warningThresholdBytes ?? defaults.warningThresholdBytes,
    };
}

export function resolveDocumentContextPolicyFromConfig(
    platformConfig: Pick<PlatformConfig, "governanceByProduct"> | null | undefined,
    productKey: string,
): ProductDocumentContextPolicy {
    const governance = platformConfig?.governanceByProduct?.[productKey];
    const defaults = DEFAULT_PRODUCT_DOCUMENT_CONTEXT_POLICY;
    return {
        maxAssetsPerPrompt: governance?.documentContextPolicy?.maxAssetsPerPrompt ?? defaults.maxAssetsPerPrompt,
        fallbackInlineExtractionMaxAssets: governance?.documentContextPolicy?.fallbackInlineExtractionMaxAssets ?? defaults.fallbackInlineExtractionMaxAssets,
    };
}

/**
 * Resolves the Layer F (governance system prompt) text for a product, with the
 * same default -> product priority chain as resolvePromptTaskSettingFromConfig.
 * Centralises a lookup that was previously inlined ad-hoc at two call sites in
 * llmRoutes.ts without the `governanceByProduct.default` fallback.
 */
export function resolveGovernanceSystemPromptFromConfig(
    platformConfig: Pick<PlatformConfig, "governanceByProduct"> | null | undefined,
    productKey: string,
    field: keyof ProductPromptTemplates = "generationSystem",
): { value: string; source: "product-override" | "platform-default" | "code-default" } {
    const fromProduct = platformConfig?.governanceByProduct?.[productKey]?.promptTemplates?.[field];
    if (fromProduct?.trim()) return { value: fromProduct, source: "product-override" };

    const fromDefault = platformConfig?.governanceByProduct?.default?.promptTemplates?.[field];
    if (fromDefault?.trim() && productKey !== "default") return { value: fromDefault, source: "platform-default" };

    return { value: "", source: "code-default" };
}

export function resolvePromptTaskSettingFromConfig(
    platformConfig: Pick<PlatformConfig, "governanceByProduct"> | null | undefined,
    productKey: string,
    taskKey: string,
): PromptTaskSetting {
    const defaultTask = (DEFAULT_PROMPT_TASK_SETTINGS[taskKey] ?? DEFAULT_PROMPT_TASK_SETTINGS.optimize_user_prompt)!;
    const fromDefault = platformConfig?.governanceByProduct?.default?.promptTaskSettings?.[taskKey];
    const fromProduct = platformConfig?.governanceByProduct?.[productKey]?.promptTaskSettings?.[taskKey];
    // Self-heal a persisted legacy 1200-token budget for full-brief-rewrite tasks whose
    // platform default has since been raised (see DEFAULT_PROMPT_TASK_SETTINGS above).
    const STALE_1200_TOKEN_BUDGET_TASK_KEYS = new Set(["zero_effort_optimize", "optimize_user_prompt"]);
    const configuredMaxCompletionTokens = fromProduct?.maxCompletionTokens ?? fromDefault?.maxCompletionTokens;
    const maxCompletionTokens = STALE_1200_TOKEN_BUDGET_TASK_KEYS.has(taskKey) && configuredMaxCompletionTokens === 1200
        ? defaultTask.maxCompletionTokens
        : configuredMaxCompletionTokens ?? defaultTask.maxCompletionTokens;

    return {
        enabled: fromProduct?.enabled ?? fromDefault?.enabled ?? defaultTask.enabled,
        provider: fromProduct?.provider || fromDefault?.provider || defaultTask.provider,
        model: fromProduct?.model || fromDefault?.model || defaultTask.model,
        temperature: fromProduct?.temperature ?? fromDefault?.temperature ?? defaultTask.temperature,
        maxCompletionTokens,
        systemTemplate: fromProduct?.systemTemplate || fromDefault?.systemTemplate || defaultTask.systemTemplate,
    };
}
