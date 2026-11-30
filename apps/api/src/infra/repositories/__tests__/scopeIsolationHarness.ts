/**
 * Scope-isolation contract for repositories of record-storing capabilities
 * (PLATFORM_CAPABILITY_RUNTIME.md, "Implementation sequence and gates": cross-user, cross-project
 * and cross-capability reads and writes fail).
 *
 * A suite seeds the same data for the tenant under test and for its neighbours — the same owner's
 * other project, another owner using the same project id, another owner's other project — then
 * calls every method of the port with the tenant's scope and checks two things:
 *
 *   1. every record the method hands back belongs to the tenant (or, for owner-wide reads, to the
 *      tenant's owner);
 *   2. no document outside the tenant changed, byte for byte.
 *
 * The suite must name a case for every public method of the repository class. A method added
 * without a case fails the suite, so a new query cannot skip the contract.
 */
import { expect } from "vitest";
import type { Db } from "mongodb";

export interface TenantScope {
    ownerUserId: string;
    projectId: string;
}

/** The tenant every case acts for, and its neighbours seeded with mirrored data. */
export const TENANT: TenantScope = { ownerUserId: "owner-a", projectId: "project-1" };
export const NEIGHBOURS: readonly TenantScope[] = [
    { ownerUserId: "owner-a", projectId: "project-2" },
    { ownerUserId: "owner-b", projectId: "project-1" },
    { ownerUserId: "owner-b", projectId: "project-3" },
];

export interface CaseResult {
    /** What the method returned; every record found inside it is checked. */
    returned?: unknown;
    /** "owner" for reads that span every project of the tenant's owner. Default "project". */
    level?: "project" | "owner";
}

export interface SeededIds {
    /** Ids of the tenant's own records. */
    tenant: string[];
    /** Ids of every neighbour's records. */
    neighbours: string[];
}

export interface IsolationSuite<R extends object> {
    collection: string;
    repository: () => R;
    /** Methods of the class that are not part of the port (private helpers). */
    internal?: readonly string[];
    /** Stores mirrored records for TENANT and every NEIGHBOUR; returns their ids. */
    seed: (repository: R) => Promise<SeededIds>;
    cases: Record<string, (repository: R, ids: SeededIds) => Promise<CaseResult>>;
}

export function publicMethods(instance: object, internal: readonly string[] = []): string[] {
    const proto = Object.getPrototypeOf(instance) as object;
    return Object.getOwnPropertyNames(proto)
        .filter((name) => name !== "constructor" && !internal.includes(name))
        .filter((name) => typeof (proto as Record<string, unknown>)[name] === "function")
        .sort();
}

function collectRecords(value: unknown, into: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
    if (Array.isArray(value)) {
        for (const item of value) collectRecords(item, into);
    } else if (value && typeof value === "object" && !(value instanceof Date)) {
        const record = value as Record<string, unknown>;
        if ("ownerUserId" in record) into.push(record);
        for (const nested of Object.values(record)) collectRecords(nested, into);
    }
    return into;
}

async function outsideTenant(db: Db, collection: string): Promise<string> {
    const docs = await db.collection(collection)
        .find({ $nor: [{ ownerUserId: TENANT.ownerUserId, projectId: TENANT.projectId }] })
        .sort({ _id: 1 })
        .toArray();
    return JSON.stringify(docs);
}

export async function assertCaseIsolated<R extends object>(db: Db, suite: IsolationSuite<R>, method: string): Promise<void> {
    await db.collection(suite.collection).deleteMany({});
    const repository = suite.repository();
    const ids = await suite.seed(repository);
    expect(ids.tenant.length, "seed must store records for the tenant").toBeGreaterThan(0);
    expect(ids.neighbours.length, "seed must store records for the neighbours").toBeGreaterThan(0);

    const before = await outsideTenant(db, suite.collection);
    const run = suite.cases[method];
    if (!run) throw new Error(`no isolation case for ${method}`);
    const result = await run(repository, ids);
    const after = await outsideTenant(db, suite.collection);

    expect(after, `${method} changed a document outside the tenant's scope`).toBe(before);
    for (const record of collectRecords(result.returned)) {
        expect(record.ownerUserId, `${method} returned another owner's record`).toBe(TENANT.ownerUserId);
        if ((result.level ?? "project") === "project") {
            expect(record.projectId, `${method} returned another project's record`).toBe(TENANT.projectId);
        }
    }
}
