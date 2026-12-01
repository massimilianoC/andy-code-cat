/**
 * The one wiring of site data (D3b): the owner's approval and preview data, the publish gate, and
 * the public read of a published site.
 */
import { ReadPublishedSiteData } from "../application/siteData/ReadPublishedSiteData";
import { SiteDataCollections } from "../application/siteData/SiteDataCollections";
import { MongoPreviewSnapshotRepository } from "../infra/repositories/MongoPreviewSnapshotRepository";
import { MongoProjectRecordRepository } from "../infra/repositories/MongoProjectRecordRepository";
import { MongoProjectRepository } from "../infra/repositories/MongoProjectRepository";
import { MongoRecordCollectionRepository } from "../infra/repositories/MongoRecordCollectionRepository";
import { MongoSiteDeploymentRepository } from "../infra/repositories/MongoSiteDeploymentRepository";
import { MongoUserRepository } from "../infra/repositories/MongoUserRepository";
import { composeManageProjectRecords } from "./composeProjectRecords";

export function composeSiteDataCollections(): SiteDataCollections {
    return new SiteDataCollections({
        collections: new MongoRecordCollectionRepository(),
        records: new MongoProjectRecordRepository(),
        manage: composeManageProjectRecords(),
        snapshots: new MongoPreviewSnapshotRepository(),
    });
}

export function composeReadPublishedSiteData(): ReadPublishedSiteData {
    return new ReadPublishedSiteData({
        deployments: new MongoSiteDeploymentRepository(),
        users: new MongoUserRepository(),
        projects: new MongoProjectRepository(),
        snapshots: new MongoPreviewSnapshotRepository(),
        collections: new MongoRecordCollectionRepository(),
        records: new MongoProjectRecordRepository(),
    });
}
