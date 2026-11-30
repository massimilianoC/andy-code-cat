import type { RecordCollectionDefinition } from "@andy-code-cat/contracts";
import type { ProjectRecordsScope, RecordCollection } from "../entities/ProjectRecord";

export type CreateRecordCollectionsOutcome =
    | { outcome: "created"; collections: RecordCollection[] }
    | { outcome: "exists"; collectionId: string }
    | { outcome: "limit" };

export interface RecordCollectionRepository {
    list(scope: ProjectRecordsScope): Promise<RecordCollection[]>;
    get(scope: ProjectRecordsScope, collectionId: string): Promise<RecordCollection | null>;
    /**
     * Creates every collection or none: "exists" when an id is taken, "limit" when the project
     * would hold more than `maxCollections`.
     */
    createMany(scope: ProjectRecordsScope, definitions: RecordCollectionDefinition[], maxCollections: number): Promise<CreateRecordCollectionsOutcome>;
    /** Replaces the definition only if the stored schemaVersion is still `expectedSchemaVersion`. */
    update(scope: ProjectRecordsScope, collectionId: string, write: { definition: RecordCollectionDefinition; schemaVersion: number; expectedSchemaVersion: number }): Promise<RecordCollection | null>;
    delete(scope: ProjectRecordsScope, collectionId: string): Promise<boolean>;
    /** Every collection of the project (project deletion). */
    deleteAll(scope: ProjectRecordsScope): Promise<number>;
}
