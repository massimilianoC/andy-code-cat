/**
 * The one wiring of the owner's records editor (PROJECT_DATA_STORE.md phase D3a). The data panel
 * reaches the same collections through RecordsProjectData in composeProjectData.ts.
 */
import { ManageProjectRecords, type RecordAssetLookup } from "../application/projectRecords/ManageProjectRecords";
import { MongoProjectAssetRepository } from "../infra/repositories/MongoProjectAssetRepository";
import { MongoProjectRecordRepository } from "../infra/repositories/MongoProjectRecordRepository";
import { MongoRecordCollectionRepository } from "../infra/repositories/MongoRecordCollectionRepository";

/** An image field names an asset the owner can use in this project (the project's, or their own library's). */
function projectAssetLookup(assets = new MongoProjectAssetRepository()): RecordAssetLookup {
    return {
        exists: async (scope, assetId) => (await assets.findById(assetId, scope.projectId, scope.ownerUserId)) !== null,
    };
}

export function composeManageProjectRecords(): ManageProjectRecords {
    return new ManageProjectRecords(new MongoRecordCollectionRepository(), new MongoProjectRecordRepository(), projectAssetLookup());
}
