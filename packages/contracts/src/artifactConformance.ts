import { z } from "zod";

/**
 * The conformance verdict of an artifact version (ARTIFACT_LIFECYCLE_SPEC.md §"Conformance gate"):
 * the checks a version must pass to be published or exported, computed deterministically over
 * its stored source, never by a model.
 *
 * `block` fails the gate (publish and ZIP refuse); `warn` is reported and healed at delivery.
 */
export const ARTIFACT_CONFORMANCE_CODES = [
    /** Runtime state in the source: the page was saved after the platform runtime ran in it. Not healable. */
    "SOURCE_HAS_RUNTIME_STATE",
    /** Delivery products in the source (runtime tag, compiled form, preview legal marks). Healed at delivery. */
    "SOURCE_HAS_DELIVERY",
    /** A copy of the css or js field inline in the html: a serialised preview. Dropped at publish. */
    "SOURCE_HAS_INLINE_COPY",
    /** render → strip does not give the source back for a delivery mode. */
    "ROUND_TRIP",
    /** A manifest form without exactly one empty slot, or a delivery that refuses to compile. */
    "FORM_SLOTS",
    /** The js field does not parse. */
    "JS_SYNTAX",
] as const;
export type ArtifactConformanceCode = (typeof ARTIFACT_CONFORMANCE_CODES)[number];

export const artifactConformanceSchema = z.object({
    version: z.literal(1),
    passed: z.boolean(),
    failures: z.array(z.object({
        code: z.enum(ARTIFACT_CONFORMANCE_CODES),
        severity: z.enum(["block", "warn"]),
        detail: z.string().max(300),
    })).max(20),
});
export type ArtifactConformance = z.infer<typeof artifactConformanceSchema>;
