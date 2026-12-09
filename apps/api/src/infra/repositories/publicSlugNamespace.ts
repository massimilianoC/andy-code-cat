import { ObjectId, type Db } from "mongodb";
import { KIOSK_PROJECT, PROJECTS_COLLECTION } from "./projectKinds";

/**
 * The one public slug namespace (docs/specs/KIOSK_MODE.md §10.3): a slug names either a published
 * site (`site_deployments.customSlug`, while deploying or live) or a kiosk (`projects.kiosk.slug` of a
 * kiosk project), never
 * both, so the same name can later become a third-level address for either without a migration.
 *
 * Each collection keeps its own unique index; across the two, every writer checks before it writes
 * and checks the other collection again after it wrote, and backs off when the other holds the
 * name. Two concurrent claims of one slug therefore cannot both succeed (at worst both back off and
 * the user tries again).
 */
export const SITE_DEPLOYMENTS_COLLECTION = "site_deployments";

/** A deploying or live site holds the slug. */
export async function isSiteSlugHeld(db: Db, slug: string, excludeDeploymentId?: string): Promise<boolean> {
    const filter: Record<string, unknown> = { customSlug: slug, status: { $in: ["deploying", "live"] } };
    if (excludeDeploymentId) filter._id = { $ne: excludeDeploymentId };
    return (await db.collection(SITE_DEPLOYMENTS_COLLECTION).countDocuments(filter, { limit: 1 })) > 0;
}

/** A kiosk holds the slug. */
export async function isKioskSlugHeld(db: Db, slug: string, excludeKioskId?: string): Promise<boolean> {
    const filter: Record<string, unknown> = { ...KIOSK_PROJECT, "kiosk.slug": slug };
    if (excludeKioskId && ObjectId.isValid(excludeKioskId)) filter._id = { $ne: new ObjectId(excludeKioskId) };
    return (await db.collection(PROJECTS_COLLECTION).countDocuments(filter, { limit: 1 })) > 0;
}

export async function isPublicSlugTaken(db: Db, slug: string, exclude: { deploymentId?: string; kioskId?: string } = {}): Promise<boolean> {
    const [site, kiosk] = await Promise.all([
        isSiteSlugHeld(db, slug, exclude.deploymentId),
        isKioskSlugHeld(db, slug, exclude.kioskId),
    ]);
    return site || kiosk;
}
