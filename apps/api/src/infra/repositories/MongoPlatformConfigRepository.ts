import type { Collection } from "mongodb";
import { getDb } from "../db/mongo";
import {
    DEFAULT_PRODUCT_ATTACHMENT_POLICY,
    DEFAULT_PRODUCT_DOCUMENT_CONTEXT_POLICY,
    DEFAULT_PROMPT_TASK_SETTINGS,
    type PlatformConfig,
    type PlatformCostRates,
} from "../../domain/entities/PlatformConfig";
import type { PlatformConfigRepository, UpdatePlatformConfigInput } from "../../domain/repositories/PlatformConfigRepository";
import { DEFAULT_USER_LIMITS } from "../../domain/entities/User";
import { EMAIL_VERIFICATION_REQUIRED_DEFAULT } from "../../application/auth/EmailVerificationPolicy";

const COLLECTION = "platform_config";
const SINGLETON_ID = "global";

interface PlatformConfigDocument {
    _id: string;
    publicSites?: PlatformConfig["publicSites"];
    registrationOpen: boolean;
    emailVerificationRequired: boolean;
    /**
     * When `emailVerificationRequired` became the switch read at sign-in (SP1). Absent on a document
     * written before: the boot step adopts the behaviour the installation had (adoptEmailVerificationSwitch).
     */
    emailVerificationSwitchSince?: Date;
    defaultUserLimits: PlatformConfig["defaultUserLimits"];
    governanceByProduct?: PlatformConfig["governanceByProduct"];
    updatedAt: Date;
    updatedByUserId?: string;
    costRates?: PlatformCostRates;
    mediaProviderPolicy?: PlatformConfig["mediaProviderPolicy"];
    backgroundRuns?: PlatformConfig["backgroundRuns"];
    accessibility?: PlatformConfig["accessibility"];
    costStatements?: PlatformConfig["costStatements"];
    email?: PlatformConfig["email"];
    seo?: PlatformConfig["seo"];
}

function toEntity(doc: PlatformConfigDocument): PlatformConfig {
    return {
        id: doc._id,
        publicSites: doc.publicSites,
        registrationOpen: doc.registrationOpen,
        emailVerificationRequired: doc.emailVerificationRequired ?? CONFIG_DEFAULTS.emailVerificationRequired,
        defaultUserLimits: doc.defaultUserLimits,
        governanceByProduct: doc.governanceByProduct,
        updatedAt: doc.updatedAt,
        updatedByUserId: doc.updatedByUserId,
        costRates: doc.costRates,
        mediaProviderPolicy: doc.mediaProviderPolicy,
        backgroundRuns: doc.backgroundRuns,
        ...(doc.accessibility ? { accessibility: doc.accessibility } : {}),
        ...(doc.costStatements ? { costStatements: doc.costStatements } : {}),
        ...(doc.email ? { email: doc.email } : {}),
        ...(doc.seo ? { seo: doc.seo } : {}),
    };
}

const DEFAULT_PRODUCT_GOVERNANCE: NonNullable<PlatformConfig["governanceByProduct"]>[string] = {
    promptTemplates: {
        generationSystem: "",
        focusedEditSystem: "",
        reviewSystem: "",
    },
    promptTaskSettings: {
        ...DEFAULT_PROMPT_TASK_SETTINGS,
    },
    injections: {
        headHtml: "",
        headerHtml: "",
        footerHtml: "",
        scriptInHead: "",
        scriptBeforeBodyClose: "",
        globalCss: "",
        googleTagManagerId: "",
        googleAnalyticsId: "",
        matomoSiteId: "",
        matomoUrl: "",
    },
    cookieBanner: {
        enabled: false,
        position: "bottom",
        texts: {},
    },
    legal: {
        privacyPolicyUrls: {},
        cookiePolicyUrls: {},
        privacyPolicyHtml: {},
        cookiePolicyHtml: {},
    },
    nginx: {
        cacheTtlSeconds: 300,
        clientMaxBodySizeMb: 20,
        extraServerDirectives: "",
    },
    attachmentPolicy: {
        ...DEFAULT_PRODUCT_ATTACHMENT_POLICY,
    },
    documentContextPolicy: {
        ...DEFAULT_PRODUCT_DOCUMENT_CONTEXT_POLICY,
    },
};

/** Safe defaults applied when the config document does not yet exist in DB. */
const CONFIG_DEFAULTS: Omit<PlatformConfigDocument, "_id" | "updatedAt"> = {
    registrationOpen: true,
    // A new installation requires a verified address to sign in (SERVICE_PLANS_AND_PAYMENTS.md §2.2).
    emailVerificationRequired: EMAIL_VERIFICATION_REQUIRED_DEFAULT,
    defaultUserLimits: { ...DEFAULT_USER_LIMITS },
    governanceByProduct: {},
};

export class MongoPlatformConfigRepository implements PlatformConfigRepository {
    private async col(): Promise<Collection<PlatformConfigDocument>> {
        const db = await getDb();
        return db.collection<PlatformConfigDocument>(COLLECTION);
    }

    /**
     * One-time boot step of SP1 (SERVICE_PLANS_AND_PAYMENTS.md §2.2). Before it, sign-in read only the
     * environment (AUTH_BYPASS_EMAIL_VERIFICATION) and the stored `emailVerificationRequired` was read
     * by nothing, so its value was never a decision. An existing document without the marker gets the
     * behaviour the installation actually had (`previouslyRequired`) and the marker; afterwards the
     * stored value is the switch. A missing document is left alone (the defaults apply). Returns
     * whether the document was changed.
     */
    async adoptEmailVerificationSwitch(previouslyRequired: boolean, now: Date = new Date()): Promise<boolean> {
        const col = await this.col();
        const result = await col.updateOne(
            { _id: SINGLETON_ID, emailVerificationSwitchSince: { $exists: false } },
            { $set: { emailVerificationRequired: previouslyRequired, emailVerificationSwitchSince: now } },
        );
        return result.modifiedCount === 1;
    }

    async get(): Promise<PlatformConfig | null> {
        const col = await this.col();
        const doc = await col.findOne({ _id: SINGLETON_ID });
        return doc ? toEntity(doc) : null;
    }

    async upsert(input: UpdatePlatformConfigInput): Promise<PlatformConfig> {
        const col = await this.col();
        const now = new Date();

        // Merge defaultUserLimits partially if provided
        const existingDoc = await col.findOne({ _id: SINGLETON_ID });
        const baseLimits = existingDoc?.defaultUserLimits ?? { ...DEFAULT_USER_LIMITS };
        const mergedLimits = input.defaultUserLimits
            ? { ...baseLimits, ...input.defaultUserLimits }
            : baseLimits;

        const existingGovernance = existingDoc?.governanceByProduct ?? {};
        const mergedGovernance: PlatformConfigDocument["governanceByProduct"] = { ...existingGovernance };

        if (input.governanceByProduct) {
            for (const [productKey, patch] of Object.entries(input.governanceByProduct)) {
                const base = existingGovernance[productKey] ?? DEFAULT_PRODUCT_GOVERNANCE;
                mergedGovernance[productKey] = {
                    promptTemplates: {
                        ...base.promptTemplates,
                        ...(patch.promptTemplates ?? {}),
                    },
                    promptTaskSettings: Object.fromEntries(
                        Object.entries({ ...DEFAULT_PROMPT_TASK_SETTINGS, ...(base.promptTaskSettings ?? {}), ...(patch.promptTaskSettings ?? {}) }).map(([taskKey, task]) => {
                            const defaults = (DEFAULT_PROMPT_TASK_SETTINGS[taskKey] ?? DEFAULT_PROMPT_TASK_SETTINGS.optimize_user_prompt)!;
                            return [
                                taskKey,
                                {
                                    enabled: task?.enabled ?? defaults.enabled,
                                    provider: task?.provider ?? defaults.provider,
                                    model: task?.model ?? defaults.model,
                                    temperature: task?.temperature ?? defaults.temperature,
                                    maxCompletionTokens: task?.maxCompletionTokens ?? defaults.maxCompletionTokens,
                                    systemTemplate: task?.systemTemplate ?? defaults.systemTemplate,
                                    systemTemplateBaselineHash: task?.systemTemplateBaselineHash,
                                },
                            ];
                        }),
                    ),
                    injections: {
                        ...base.injections,
                        ...(patch.injections ?? {}),
                    },
                    cookieBanner: {
                        ...(base.cookieBanner ?? { enabled: false, position: "bottom", texts: {} }),
                        ...(patch.cookieBanner ?? {}),
                    },
                    legal: {
                        ...(base.legal ?? { privacyPolicyUrls: {}, cookiePolicyUrls: {}, privacyPolicyHtml: {}, cookiePolicyHtml: {} }),
                        ...(patch.legal ?? {}),
                    },
                    nginx: {
                        ...base.nginx,
                        ...(patch.nginx ?? {}),
                    },
                    attachmentPolicy: {
                        ...(base.attachmentPolicy ?? DEFAULT_PRODUCT_ATTACHMENT_POLICY),
                        ...(patch.attachmentPolicy ?? {}),
                    },
                    documentContextPolicy: {
                        ...(base.documentContextPolicy ?? DEFAULT_PRODUCT_DOCUMENT_CONTEXT_POLICY),
                        ...(patch.documentContextPolicy ?? {}),
                    },
                };
            }
        }

        const setFields: Partial<PlatformConfigDocument> = {
            updatedAt: now,
            defaultUserLimits: mergedLimits,
            governanceByProduct: mergedGovernance,
        };
        if (input.publicSites !== undefined) {
            setFields.publicSites = { ...input.publicSites };
        }
        if (input.registrationOpen !== undefined) {
            setFields.registrationOpen = input.registrationOpen;
        }
        if (input.emailVerificationRequired !== undefined) {
            setFields.emailVerificationRequired = input.emailVerificationRequired;
            setFields.emailVerificationSwitchSince = existingDoc?.emailVerificationSwitchSince ?? now;
        }
        if (input.updatedByUserId !== undefined) {
            setFields.updatedByUserId = input.updatedByUserId;
        }
        if (input.costRates !== undefined) {
            const existingRates = existingDoc?.costRates;
            const inputRates = input.costRates;
            // Deep-merge perType: new entries are merged key by key with existing ones
            let mergedPerType: PlatformCostRates["perType"] = existingRates?.perType;
            if (inputRates.perType !== undefined) {
                mergedPerType = { ...(existingRates?.perType ?? {}), ...inputRates.perType };
            }
            setFields.costRates = {
                ...existingRates,
                ...inputRates,
                perType: mergedPerType,
                updatedAt: new Date(),
                updatedByUserId: inputRates.updatedByUserId ?? input.updatedByUserId,
            } as PlatformCostRates;
        }
        if (input.backgroundRuns !== undefined) {
            setFields.backgroundRuns = { ...(existingDoc?.backgroundRuns ?? {}), ...input.backgroundRuns };
        }
        if (input.accessibility !== undefined) {
            setFields.accessibility = { ...(existingDoc?.accessibility ?? {}), ...input.accessibility };
        }
        if (input.costStatements !== undefined) {
            setFields.costStatements = { ...(existingDoc?.costStatements ?? {}), ...input.costStatements };
        }
        if (input.email !== undefined) {
            setFields.email = { ...(existingDoc?.email ?? {}), ...input.email };
        }
        if (input.seo !== undefined) {
            setFields.seo = { ...(existingDoc?.seo ?? {}), ...input.seo };
        }
        if (input.mediaProviderPolicy !== undefined) {
            setFields.mediaProviderPolicy = {
                ...(existingDoc?.mediaProviderPolicy ?? {}),
                ...input.mediaProviderPolicy,
                stockImage: {
                    ...(existingDoc?.mediaProviderPolicy?.stockImage ?? {}),
                    ...(input.mediaProviderPolicy.stockImage ?? {}),
                },
            } as PlatformConfig["mediaProviderPolicy"];
        }

        await col.updateOne(
            { _id: SINGLETON_ID },
            {
                $set: setFields,
                // Only the fields this update does not set: one path in both $set and $setOnInsert is
                // refused by MongoDB ("would create a conflict").
                $setOnInsert: {
                    _id: SINGLETON_ID,
                    ...(setFields.registrationOpen === undefined ? { registrationOpen: CONFIG_DEFAULTS.registrationOpen } : {}),
                    ...(setFields.emailVerificationRequired === undefined
                        ? { emailVerificationRequired: CONFIG_DEFAULTS.emailVerificationRequired, emailVerificationSwitchSince: now }
                        : {}),
                },
            },
            { upsert: true }
        );

        const updated = await col.findOne({ _id: SINGLETON_ID });
        if (!updated) {
            throw new Error("Failed to load platform config after upsert");
        }
        return toEntity(updated);
    }
}
