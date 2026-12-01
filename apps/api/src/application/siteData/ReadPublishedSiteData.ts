import {
    RECORD_KEY_PATTERN,
    collectionsOf,
    normalizeSiteDataQuery,
    parseServiceManifest,
    siteDataCursor,
    type RecordCollectionDefinition,
    type SiteDataFieldShape,
    type SiteDataPage,
    type SiteDataQuery,
    type SiteDataRecord,
    type SiteDataRouteErrorCode,
    type SiteDataScalar,
} from "@andy-code-cat/contracts";
import type { ProjectRecord, RecordIndexEntry } from "../../domain/entities/ProjectRecord";
import type { PreviewSnapshotRepository } from "../../domain/repositories/PreviewSnapshotRepository";
import type { ProjectRecordRepository } from "../../domain/repositories/ProjectRecordRepository";
import type { ProjectRepository } from "../../domain/repositories/ProjectRepository";
import type { RecordCollectionRepository } from "../../domain/repositories/RecordCollectionRepository";
import type { SiteDeploymentRepository } from "../../domain/repositories/SiteDeploymentRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";

const PUBLISH_ID_RE = /^[a-z0-9]{6,12}$/;
const COLLECTION_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const SNAPSHOT_CACHE_SIZE = 200;

export type ReadPublishedSiteDataResult =
    | { outcome: "ok"; body: SiteDataPage | SiteDataRecord }
    | { outcome: "refused"; status: number; code: SiteDataRouteErrorCode };

export interface ReadPublishedSiteDataInput {
    publishId: string;
    collectionId: string;
    /** A detail read; absent for a list. */
    key?: string;
    /** Null: the query string itself was malformed. */
    query: SiteDataQuery | null;
}

/** The public shape of a collection: only fields the owner made public can be read, filtered or sorted. */
function publicShape(definition: RecordCollectionDefinition): SiteDataFieldShape[] {
    return definition.fields
        .filter((field) => field.public)
        .map((field) => ({ id: field.key, type: field.type === "longtext" ? "text" : field.type, indexed: field.indexed, ...(field.refCollection ? { collection: field.refCollection } : {}) }));
}

function publicData(record: ProjectRecord, shape: readonly SiteDataFieldShape[]): SiteDataRecord {
    const out: SiteDataRecord = { key: record.key };
    for (const field of shape) {
        const value = record.data[field.id];
        if (value !== undefined && value !== "") out[field.id] = value;
    }
    return out;
}

/**
 * The public read of a published site's records (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §8.4):
 *
 *   publishId → live deployment → not suspended → owner exists and is not blocked → project owned
 *   by that owner → the DEPLOYED version declares the collection → the collection exists, is
 *   public-read content → the query names public indexed fields → published records only,
 *   projected to their public fields, refs as keys (expanded: the target's public fields, or null).
 *
 * The request contributes the publishId, the collection, a key and the query; nothing else. Every
 * read carries the full scope taken from the deployment.
 */
export class ReadPublishedSiteData {
    private readonly declared = new Map<string, Set<string>>();

    constructor(private readonly deps: {
        deployments: Pick<SiteDeploymentRepository, "findByPublishId">;
        users: Pick<UserRepository, "findById">;
        projects: Pick<ProjectRepository, "findById">;
        snapshots: Pick<PreviewSnapshotRepository, "findById">;
        collections: Pick<RecordCollectionRepository, "get">;
        records: Pick<ProjectRecordRepository, "queryPublished" | "findByKeys" | "findByIds">;
    }) { }

    async execute(input: ReadPublishedSiteDataInput): Promise<ReadPublishedSiteDataResult> {
        const refuse = (status: number, code: SiteDataRouteErrorCode): ReadPublishedSiteDataResult => ({ outcome: "refused", status, code });
        if (!PUBLISH_ID_RE.test(input.publishId)) return refuse(404, "DATA_SITE_NOT_FOUND");
        if (!COLLECTION_ID_RE.test(input.collectionId)) return refuse(404, "DATA_COLLECTION_NOT_FOUND");
        if (input.key !== undefined && (input.key.length > 48 || !RECORD_KEY_PATTERN.test(input.key))) return refuse(404, "DATA_RECORD_NOT_FOUND");

        const deployment = await this.deps.deployments.findByPublishId(input.publishId);
        if (!deployment || deployment.status !== "live") return refuse(404, "DATA_SITE_NOT_FOUND");
        if (deployment.isAdminBlocked) return refuse(403, "DATA_SITE_SUSPENDED");
        const owner = await this.deps.users.findById(deployment.userId);
        if (!owner || owner.isBlocked) return refuse(403, "DATA_SITE_SUSPENDED");
        const project = await this.deps.projects.findById(deployment.projectId);
        if (!project || project.ownerUserId !== deployment.userId) return refuse(404, "DATA_SITE_NOT_FOUND");

        // A site reads only the collections its own deployed version declares.
        if (!(await this.declaredBy(deployment.projectId, deployment.snapshotId)).has(input.collectionId)) return refuse(404, "DATA_COLLECTION_NOT_FOUND");
        const scope = { ownerUserId: deployment.userId, projectId: deployment.projectId };
        const collection = await this.deps.collections.get(scope, input.collectionId);
        if (!collection || collection.definition.kind !== "content" || collection.definition.access !== "public_read") return refuse(404, "DATA_COLLECTION_NOT_FOUND");

        const shape = publicShape(collection.definition);
        if (input.query === null) return refuse(400, "DATA_QUERY_INVALID");
        const query = normalizeSiteDataQuery(shape, input.key !== undefined ? { expand: input.query.expand } : input.query);
        if (!query.ok) return refuse(400, "DATA_QUERY_INVALID");
        const recordScope = { ...scope, collectionId: input.collectionId };

        if (input.key !== undefined) {
            const [record] = await this.deps.records.findByKeys(recordScope, [input.key]);
            if (!record || record.status !== "published") return refuse(404, "DATA_RECORD_NOT_FOUND");
            const [item] = await this.present([record], shape, query.expand, scope);
            return { outcome: "ok", body: item! };
        }

        const where: Array<{ k: string; v: RecordIndexEntry["v"] }> = [];
        for (const entry of query.where) {
            const value = await this.indexValue(entry.field, entry.value, scope);
            // A filter on a ref names a key no record has: nothing matches.
            if (value === null) return { outcome: "ok", body: { items: [], next: null } };
            where.push({ k: entry.field.id, v: value });
        }
        const page = await this.deps.records.queryPublished(recordScope, {
            where,
            sort: query.sort ? { k: query.sort.field.id, direction: query.sort.direction } : null,
            skip: query.offset,
            limit: query.limit,
        });
        const items = await this.present(page.items, shape, query.expand, scope);
        const nextOffset = query.offset + query.limit;
        return { outcome: "ok", body: { items, next: nextOffset < page.total ? siteDataCursor(nextOffset) : null } };
    }

    /** What the index holds for a `where` value: dates as dates, a ref as the target's id. */
    private async indexValue(field: SiteDataFieldShape, value: SiteDataScalar, scope: { ownerUserId: string; projectId: string }): Promise<RecordIndexEntry["v"] | null> {
        if (field.type === "date" && typeof value === "string") return new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
        if (field.type === "ref") {
            const [target] = await this.deps.records.findByKeys({ ...scope, collectionId: field.collection! }, [String(value)]);
            return target ? target.id : null;
        }
        return value;
    }

    /** Public fields; refs as keys, or the published target's public fields when expanded. */
    private async present(records: readonly ProjectRecord[], shape: readonly SiteDataFieldShape[], expand: readonly SiteDataFieldShape[], scope: { ownerUserId: string; projectId: string }): Promise<SiteDataRecord[]> {
        const targets = new Map<string, { record: ProjectRecord; shape: SiteDataFieldShape[] }>();
        for (const field of shape.filter((item) => item.type === "ref")) {
            const ids = [...new Set(records.map((record) => record.data[field.id]).filter((value): value is string => typeof value === "string"))];
            if (ids.length === 0) continue;
            const expanded = expand.includes(field);
            const targetCollection = expanded ? await this.deps.collections.get(scope, field.collection!) : null;
            // Expansion is one level: the target's own refs are not part of its public face.
            const targetShape = targetCollection && targetCollection.definition.access === "public_read"
                ? publicShape(targetCollection.definition).filter((item) => item.type !== "ref")
                : null;
            for (const target of await this.deps.records.findByIds({ ...scope, collectionId: field.collection! }, ids)) {
                // Drafts are never visible: a ref to one reads as null, like a missing target.
                if (target.status !== "published" || (expanded && !targetShape)) continue;
                targets.set(`${field.id}:${target.id}`, { record: target, shape: targetShape ?? [] });
            }
        }
        return records.map((record) => {
            const out = publicData(record, shape);
            for (const field of shape.filter((item) => item.type === "ref")) {
                const id = record.data[field.id];
                if (typeof id !== "string") continue;
                const target = targets.get(`${field.id}:${id}`) ?? null;
                out[field.id] = !target
                    ? null
                    : expand.includes(field)
                        ? publicData(target.record, target.shape) as { key: string } & Record<string, SiteDataScalar>
                        : target.record.key;
            }
            return out;
        });
    }

    private async declaredBy(projectId: string, snapshotId: string): Promise<Set<string>> {
        const cached = this.declared.get(snapshotId);
        if (cached) return cached;
        const snapshot = await this.deps.snapshots.findById(projectId, snapshotId);
        const parsed = parseServiceManifest(snapshot?.serviceManifest);
        const ids = new Set(parsed?.success ? collectionsOf(parsed.data).map((collection) => collection.id) : []);
        // Versions never change: the declaration of a snapshot can be kept.
        if (snapshot) {
            if (this.declared.size >= SNAPSHOT_CACHE_SIZE) this.declared.delete(this.declared.keys().next().value!);
            this.declared.set(snapshotId, ids);
        }
        return ids;
    }
}
