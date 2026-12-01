/**
 * Computes the artifact profile (M1 scanner, docs/specs/ARTIFACT_SCANNER.md) for every ACTIVE
 * version that has none — versions written before the scanner shipped show no shelf badges.
 *
 * Deterministic and free: no model call, the stored HTML/CSS/JS and manifest are only read; the
 * single write is `metadata.artifactProfile` on versions that lack it. Idempotent.
 *
 *   node apps/api/dist/scripts/backfill-artifact-profiles.js            # write
 *   node apps/api/dist/scripts/backfill-artifact-profiles.js --dry-run  # count only
 */
import { MongoClient } from "mongodb";
import { scanArtifact } from "../application/artifacts/scanner/scanArtifact";

async function main(): Promise<void> {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error("MONGODB_URI is required");
        process.exit(1);
    }
    const dryRun = process.argv.includes("--dry-run");
    const client = await MongoClient.connect(uri);
    try {
        const db = client.db();
        const projects = new Map<string, string | undefined>();
        for (const project of await db.collection("projects").find({}, { projection: { presetId: 1 } }).toArray()) {
            projects.set(String(project._id), project.presetId as string | undefined);
        }
        const cursor = db.collection("preview_snapshots").find(
            { isActive: true, "metadata.artifactProfile": { $exists: false } },
            { projection: { projectId: 1, artifacts: 1, serviceManifest: 1 } },
        );
        let scanned = 0;
        let failed = 0;
        for await (const snapshot of cursor) {
            const artifacts = (snapshot.artifacts ?? {}) as { html?: string; css?: string; js?: string };
            if (!artifacts.html) continue;
            try {
                const profile = scanArtifact({
                    html: artifacts.html,
                    css: artifacts.css ?? "",
                    js: artifacts.js ?? "",
                    serviceManifest: snapshot.serviceManifest,
                    presetId: projects.get(String(snapshot.projectId)),
                });
                if (!dryRun) {
                    await db.collection("preview_snapshots").updateOne(
                        { _id: snapshot._id, "metadata.artifactProfile": { $exists: false } },
                        { $set: { "metadata.artifactProfile": profile } },
                    );
                }
                scanned += 1;
            } catch (error) {
                failed += 1;
                console.warn("[backfill-artifact-profiles] scan failed", { snapshotId: String(snapshot._id), error: error instanceof Error ? error.message : "unknown" });
            }
        }
        console.log(`[backfill-artifact-profiles] ${dryRun ? "would profile" : "profiled"} ${scanned} active version(s), ${failed} failed`);
    } finally {
        await client.close();
    }
}

void main();
