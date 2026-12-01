import { dateRangeCondition } from "./dateRangeFilter";
import { randomUUID } from "crypto";
import type { Collection, Filter } from "mongodb";
import { getDb } from "../db/mongo";
import type {
    FormSubmission,
    FormSubmissionExportQuery,
    FormSubmissionGroup,
    FormSubmissionListQuery,
    FormSubmissionProjectScope,
    FormSubmissionScope,
    FormSubmissionUsage,
    NewFormSubmission,
} from "../../domain/entities/FormSubmission";
import type { FormSubmissionRepository } from "../../domain/repositories/FormSubmissionRepository";

/**
 * One shared collection for every project's form submissions (PLATFORM_CAPABILITY_RUNTIME.md
 * "Multi-tenant data architecture"): never a collection or a database per project. Isolation comes
 * from the scope, which every method takes whole and spreads into every filter.
 */
const COLLECTION = "form_submissions";

type FormSubmissionDocument = Omit<FormSubmission, "id"> & { _id: string };

function toEntity(doc: FormSubmissionDocument): FormSubmission {
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

function projectFilter(scope: FormSubmissionProjectScope, formId?: string): Filter<FormSubmissionDocument> {
    const filter: Filter<FormSubmissionDocument> = { ownerUserId: scope.ownerUserId, projectId: scope.projectId };
    if (formId !== undefined) filter.formId = formId;
    return filter;
}

/** The owner's view: project (and form), plus optional text search and date range. */
function viewFilter(scope: FormSubmissionProjectScope, query: FormSubmissionExportQuery): Filter<FormSubmissionDocument> {
    const search = query.search?.trim();
    const created = dateRangeCondition(query);
    return {
        ...projectFilter(scope, query.formId),
        ...(search ? searchClause(search) : {}),
        ...(created ? { createdAt: created } : {}),
    } as Filter<FormSubmissionDocument>;
}

/** A string field whose value equals `value`, case-insensitively — an exact match, never a pattern. */
function fieldValueClause(value: string) {
    return {
        $expr: {
            $in: [
                value.trim().toLowerCase(),
                {
                    $map: {
                        input: { $objectToArray: "$fields" },
                        as: "field",
                        in: { $cond: [{ $eq: [{ $type: "$$field.v" }, "string"] }, { $toLower: { $trim: { input: "$$field.v" } } }, null] },
                    },
                },
            ],
        },
    };
}

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Plain-text match against the string values of `fields`. The search text is escaped, so it is a
 * literal substring and never a pattern or a query operator.
 */
function searchClause(search: string) {
    return {
        $expr: {
            $gt: [{
                $size: {
                    $filter: {
                        input: { $objectToArray: "$fields" },
                        cond: {
                            $and: [
                                { $eq: [{ $type: "$$this.v" }, "string"] },
                                { $regexMatch: { input: "$$this.v", regex: escapeRegex(search), options: "i" } },
                            ],
                        },
                    },
                },
            }, 0],
        },
    };
}

export class MongoFormSubmissionRepository implements FormSubmissionRepository {
    private async col(): Promise<Collection<FormSubmissionDocument>> {
        const db = await getDb();
        return db.collection<FormSubmissionDocument>(COLLECTION);
    }

    /**
     * Called once by the boot index step (infra/db/ensureDatabaseIndexes.ts). The retention TTL
     * index is created there too, by backfillFormSubmissionExpiry.
     */
    async ensureIndexes(): Promise<void> {
        const col = await this.col();
        await col.createIndex({ ownerUserId: 1, projectId: 1, formId: 1, createdAt: -1 }, { name: "form_submissions_scope_created" });
    }

    async create(scope: FormSubmissionScope, submission: NewFormSubmission, expiresAt: Date): Promise<FormSubmission> {
        const col = await this.col();
        const fields = { ...submission.fields };
        const doc: FormSubmissionDocument = {
            _id: randomUUID(),
            ownerUserId: scope.ownerUserId,
            projectId: scope.projectId,
            formId: scope.formId,
            publishId: submission.publishId,
            snapshotId: submission.snapshotId,
            fields,
            privacyNoticeVersion: submission.privacyNoticeVersion,
            ipHash: submission.ipHash,
            createdAt: new Date(),
            expiresAt,
            sizeBytes: Buffer.byteLength(JSON.stringify(fields), "utf8"),
        };
        await col.insertOne(doc);
        return toEntity(doc);
    }

    async usage(scope: FormSubmissionScope): Promise<FormSubmissionUsage> {
        const col = await this.col();
        const [formRecords, totals] = await Promise.all([
            col.countDocuments(projectFilter(scope, scope.formId)),
            col.aggregate<{ records: number; bytes: number }>([
                { $match: projectFilter(scope) },
                // Records stored before sizes were kept count with the BSON size of their fields.
                { $group: { _id: null, records: { $sum: 1 }, bytes: { $sum: { $ifNull: ["$sizeBytes", { $ifNull: [{ $bsonSize: "$fields" }, 0] }] } } } },
            ]).toArray(),
        ]);
        return { formRecords, projectRecords: totals[0]?.records ?? 0, projectBytes: totals[0]?.bytes ?? 0 };
    }

    async groups(scope: FormSubmissionProjectScope): Promise<FormSubmissionGroup[]> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: string; records: number; lastWriteAt: Date }>([
            { $match: projectFilter(scope) },
            { $group: { _id: "$formId", records: { $sum: 1 }, lastWriteAt: { $max: "$createdAt" } } },
            { $sort: { _id: 1 } },
        ]).toArray();
        return rows.map((row) => ({ formId: row._id, records: row.records, lastWriteAt: row.lastWriteAt }));
    }

    /** Stored submissions of every project of the owner, by project (superadmin analytics). */
    async countByProjectForOwner(ownerUserId: string): Promise<Record<string, number>> {
        const col = await this.col();
        const rows = await col.aggregate<{ _id: string; count: number }>([
            { $match: { ownerUserId } },
            { $group: { _id: "$projectId", count: { $sum: 1 } } },
        ]).toArray();
        return Object.fromEntries(rows.map((row) => [row._id, row.count]));
    }

    async list(scope: FormSubmissionProjectScope, query: FormSubmissionListQuery): Promise<{ items: FormSubmission[]; total: number }> {
        const col = await this.col();
        const filter = viewFilter(scope, query);
        const [docs, total] = await Promise.all([
            col.find(filter).sort({ createdAt: -1, _id: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).toArray(),
            col.countDocuments(filter),
        ]);
        return { items: docs.map(toEntity), total };
    }

    async listNewest(scope: FormSubmissionProjectScope, query: FormSubmissionExportQuery, max: number): Promise<FormSubmission[]> {
        const col = await this.col();
        const docs = await col.find(viewFilter(scope, query)).sort({ createdAt: -1, _id: -1 }).limit(max).toArray();
        return docs.map(toEntity);
    }

    async findByFieldValue(scope: FormSubmissionProjectScope, value: string, max: number): Promise<FormSubmission[]> {
        const col = await this.col();
        const docs = await col.find({ ...projectFilter(scope), ...fieldValueClause(value) } as Filter<FormSubmissionDocument>)
            .sort({ createdAt: -1, _id: -1 }).limit(max).toArray();
        return docs.map(toEntity);
    }

    async deleteByFieldValue(scope: FormSubmissionProjectScope, value: string): Promise<number> {
        const col = await this.col();
        const result = await col.deleteMany({ ...projectFilter(scope), ...fieldValueClause(value) } as Filter<FormSubmissionDocument>);
        return result.deletedCount;
    }

    async deleteById(scope: FormSubmissionProjectScope, submissionId: string): Promise<boolean> {
        const col = await this.col();
        const result = await col.deleteOne({ _id: submissionId, ...projectFilter(scope) });
        return result.deletedCount === 1;
    }

    async deleteMany(scope: FormSubmissionProjectScope, formId?: string): Promise<number> {
        const col = await this.col();
        const result = await col.deleteMany(projectFilter(scope, formId));
        return result.deletedCount;
    }
}
