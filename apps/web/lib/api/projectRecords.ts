/**
 * Owner's records editor (PROJECT_DATA_STORE.md phase D3a): collections and their records. Every
 * call carries x-project-id; the API also requires the path to name the same project.
 */
import type {
    CreateRecordCollectionsInput,
    ProjectRecordDto,
    ProjectRecordPageDto,
    ProjectRecordsOverviewDto,
    RecordCollectionDefinitionInput,
    RecordCollectionDto,
    RecordStatus,
} from "@andy-code-cat/contracts";
import { call } from "./call";

const headers = (token: string, projectId: string) => ({ Authorization: `Bearer ${token}`, "x-project-id": projectId });
const basePath = (projectId: string) => `/v1/projects/${encodeURIComponent(projectId)}/records`;
const collectionPath = (projectId: string, collectionId: string) => `${basePath(projectId)}/collections/${encodeURIComponent(collectionId)}`;
const recordsPath = (projectId: string, collectionId: string) => `${collectionPath(projectId, collectionId)}/records`;

function queryString(params: Record<string, string | number | undefined>): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== "") search.set(key, String(value));
    }
    const text = search.toString();
    return text ? `?${text}` : "";
}

export function getProjectRecordsOverview(token: string, projectId: string) {
    return call<ProjectRecordsOverviewDto>("GET", basePath(projectId), undefined, headers(token, projectId));
}

export function createRecordCollections(token: string, projectId: string, input: CreateRecordCollectionsInput) {
    return call<{ collections: RecordCollectionDto[] }>("POST", `${basePath(projectId)}/collections`, input, headers(token, projectId));
}

export function updateRecordCollection(token: string, projectId: string, collectionId: string, definition: RecordCollectionDefinitionInput) {
    return call<RecordCollectionDto>("PUT", collectionPath(projectId, collectionId), { definition }, headers(token, projectId));
}

/** `confirm` must be the collection id, typed by the owner. */
export function deleteRecordCollection(token: string, projectId: string, collectionId: string, confirm: string) {
    return call<{ removed: number }>("DELETE", `${collectionPath(projectId, collectionId)}${queryString({ confirm })}`, undefined, headers(token, projectId));
}

export function listProjectRecords(
    token: string,
    projectId: string,
    collectionId: string,
    query: { page?: number; limit?: number; status?: RecordStatus; search?: string } = {},
) {
    return call<ProjectRecordPageDto>("GET", `${recordsPath(projectId, collectionId)}${queryString(query)}`, undefined, headers(token, projectId));
}

export function createProjectRecord(token: string, projectId: string, collectionId: string, input: { data: Record<string, unknown>; status?: RecordStatus }) {
    return call<ProjectRecordDto>("POST", recordsPath(projectId, collectionId), input, headers(token, projectId));
}

export function updateProjectRecord(
    token: string,
    projectId: string,
    collectionId: string,
    recordId: string,
    input: { data: Record<string, unknown>; status?: RecordStatus; revision: number },
) {
    return call<ProjectRecordDto>("PUT", `${recordsPath(projectId, collectionId)}/${encodeURIComponent(recordId)}`, input, headers(token, projectId));
}

export function deleteProjectRecord(token: string, projectId: string, collectionId: string, recordId: string) {
    return call<void>("DELETE", `${recordsPath(projectId, collectionId)}/${encodeURIComponent(recordId)}`, undefined, headers(token, projectId));
}
