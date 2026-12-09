/**
 * Sets how published sites are addressed (PlatformConfig.publicSites) — the same write as the
 * "Published sites" card in /admin/config, for a deploy or an installer run where the panel is not
 * at hand. It validates with the same schema as the panel, so it refuses what the panel refuses.
 *
 * Usage (inside the api container):
 *   node apps/api/dist/scripts/set-public-sites.js path https://sites.example.com
 *   node apps/api/dist/scripts/set-public-sites.js path            (sites on the API origin)
 *   node apps/api/dist/scripts/set-public-sites.js subdomain example.com
 *   node apps/api/dist/scripts/set-public-sites.js subdomain demo.example.com 8443 https://sites.example.com:8443
 *       (site addresses on port 8443; the sites origin gives each site a beta path address)
 *   ... subdomain demo.example.com 8443 https://sites.example.com:8443 --short a,b --reserved www,mail
 *       (labels kept as short links on the hosting side; names the hosting side uses for itself)
 *
 * Nothing is migrated: deployments store only /p/{publishId} and their slug, so every existing
 * site takes the new address immediately. When the setting changes, the head of every live site is
 * re-rendered (canonical, og:url, robots — SEO_PUBLISHED_SITES.md), as the admin panel does.
 */
import { publicSitesConfigSchema } from "@andy-code-cat/contracts";
import { closeDb } from "../infra/db/mongo";
import { MongoPlatformConfigRepository } from "../infra/repositories/MongoPlatformConfigRepository";
import { resolvePublicSitesConfig } from "../application/publish/publicSiteAddress";
import { composePublishProject } from "../composition/composeVibeEntryStages";

async function run() {
    const args = process.argv.slice(2);
    const flag = (name: string): string[] | undefined => {
        const index = args.indexOf(name);
        if (index < 0) return undefined;
        const [value = ""] = args.splice(index, 2).slice(1);
        return value.split(",").map((label) => label.trim()).filter(Boolean);
    };
    const shortLinkLabels = flag("--short");
    const reservedLabels = flag("--reserved");
    const [urlMode, value = "", port = "", betaOrigin = ""] = args;
    const parsed = publicSitesConfigSchema.safeParse(
        urlMode === "subdomain"
            ? {
                urlMode, publicDomain: value, ...(port ? { publicPort: port } : {}), sitesOrigin: betaOrigin,
                ...(shortLinkLabels ? { shortLinkLabels } : {}), ...(reservedLabels ? { reservedLabels } : {}),
            }
            : { urlMode, sitesOrigin: value },
    );
    if (!parsed.success) {
        throw new Error(
            `Usage: set-public-sites path [<sites origin>] | set-public-sites subdomain <domain> [<port> [<beta sites origin>]] [--short a,b] [--reserved c,d] — ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        );
    }

    const repository = new MongoPlatformConfigRepository();
    const before = resolvePublicSitesConfig(await repository.get());
    const updated = await repository.upsert({ publicSites: parsed.data });
    const after = resolvePublicSitesConfig(updated);
    console.log(`[set-public-sites] before: ${JSON.stringify(before)}`);
    console.log(`[set-public-sites] after:  ${JSON.stringify(after)}`);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
        const result = await composePublishProject().rerenderAllLive("public-sites-config");
        console.log(`[set-public-sites] live sites re-rendered: ${result.rendered}, failed: ${result.failed}`);
    }
}

run()
    .then(async () => {
        await closeDb();
    })
    .catch(async (error) => {
        console.error("[set-public-sites] failed:", error instanceof Error ? error.message : error);
        await closeDb().catch(() => undefined);
        process.exit(1);
    });
