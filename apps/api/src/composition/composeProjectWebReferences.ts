/**
 * Wiring of the Vibe link-reading step (STYLE_FROM_URL.md §8, U2) and of the STYLE REFERENCE block.
 *
 * One ReadProjectWebReferences per process, built on the one ReadWebReference of the process
 * (composeReadWebReference): the per-host spacing and the one-job-per-account queue hold across the
 * API's routes and the worker's steps.
 */
import { ReadProjectWebReferences } from "../application/webReference/ReadProjectWebReferences";
import { ResolveWebReferenceContext } from "../application/webReference/ResolveWebReferenceContext";
import { AddUrlReference } from "../application/use-cases/AddUrlReference";
import { MongoProjectAssetRepository } from "../infra/repositories/MongoProjectAssetRepository";
import { getFileStorage } from "../infra/storage/StorageFactory";
import { composeReadWebReference } from "./composeReadWebReference";

let processInstance: ReadProjectWebReferences | null = null;

export function composeReadProjectWebReferences(): ReadProjectWebReferences {
    if (!processInstance) {
        const assets = new MongoProjectAssetRepository();
        processInstance = new ReadProjectWebReferences({
            assets,
            addUrlReference: new AddUrlReference(assets),
            storage: getFileStorage(),
            reader: composeReadWebReference(),
        });
    }
    return processInstance;
}

export function composeResolveWebReferenceContext(): ResolveWebReferenceContext {
    return new ResolveWebReferenceContext(new MongoProjectAssetRepository());
}
