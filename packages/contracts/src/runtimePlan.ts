import { z } from "zod";

/**
 * What the platform runtime delivers with one document (docs/specs/ANDY_RUNTIME.md §2): the
 * modules it resolved, the capabilities they serve and the single bundle file that carries them.
 * Public and non-secret; computed by `resolveAndyRuntimePlan`, never stored in a version.
 */
export const ANDY_RUNTIME_PLAN_VERSION = "runtime-plan-v2" as const;

/**
 * Transports a delivery can name. `platform`: the platform's own endpoints and the Arcade shell.
 * `kit`: the standalone server of the ZIP export (`server/server.mjs`), refused when it is absent.
 */
export const ANDY_TRANSPORTS = ["platform", "kit"] as const;
export type AndyTransportName = (typeof ANDY_TRANSPORTS)[number];

export const runtimeModuleRefSchema = z.object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
    version: z.number().int().min(1),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export const runtimeCapabilitySchema = z.discriminatedUnion("id", [
    z.object({
        id: z.literal("forms"),
        mode: z.enum(["mailto", "capture"]),
        manifestVersion: z.literal("service-manifest-v1"),
    }).strict(),
    z.object({
        id: z.literal("arcade"),
        /** `reference`: the artifact calls the SDK; `forced`: the Arcade shell always loads it. */
        activation: z.enum(["reference", "forced"]),
    }).strict(),
    /** `Andy.site`: pages and the mobile menu, activated by their markers. Client-only. */
    z.object({ id: z.literal("site") }).strict(),
    /** `Andy.data`: lists and detail pages filled from project records (D3b). */
    z.object({ id: z.literal("data") }).strict(),
]);

export const runtimePlanSchema = z.object({
    version: z.literal(ANDY_RUNTIME_PLAN_VERSION),
    sdkVersion: z.number().int().min(1),
    /** Which transport the modules use for capabilities that reach a server. */
    transport: z.enum(ANDY_TRANSPORTS),
    modules: z.array(runtimeModuleRefSchema).min(1).max(32),
    capabilities: z.array(runtimeCapabilitySchema).max(16),
    bundle: z.object({
        fileName: z.string().regex(/^pf-runtime\.[a-f0-9]{12}\.js$/),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }).strict(),
}).strict();

export type RuntimeModuleRef = z.infer<typeof runtimeModuleRefSchema>;
export type RuntimeCapability = z.infer<typeof runtimeCapabilitySchema>;
export type RuntimePlan = z.infer<typeof runtimePlanSchema>;
