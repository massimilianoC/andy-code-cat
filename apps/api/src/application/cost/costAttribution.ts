/**
 * Who a cost was spent for, carried along a unit of work instead of through every call site
 * (docs/specs/KIOSK_MODE.md §12.6 K4, COST_TRANSACTION_LEDGER_SPEC.md).
 *
 * A kiosk run is the owner's run (the owner pays, `userId` = owner), and its ledger rows must carry
 * the kiosk's id so the kiosk's monthly spending cap and its Costi section can read them. The calls
 * that cost money are many and deep (classification, brief, generation, images); rather than thread
 * a `kioskId` through each, the run's worker and the guest proposal route run their work inside an
 * attribution, and the one ledger writer (CostTransactionService) stamps it on every row it writes
 * when the caller did not name one. Outside an attribution nothing changes.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export interface CostAttribution {
    /** The kiosk the work runs for. */
    kioskId: string;
    /** The account that asked for it, when not the paying owner (a kiosk editor's run). */
    actorUserId?: string;
    /** The work is an anonymous guest's (a guest run, a guest proposal): its rows are `kioskGuest`. */
    guest?: true;
    /** The guest's network as an opaque salted hash: the per-IP guest spending cap's rows (C2 §10.8). */
    guestIpKey?: string;
}

const storage = new AsyncLocalStorage<CostAttribution>();

/** Runs `work` with every ledger row it writes attributed to `attribution` (none: unchanged). */
export function runWithCostAttribution<T>(attribution: CostAttribution | null | undefined, work: () => T): T {
    return attribution ? storage.run({ ...attribution }, work) : work();
}

/** The attribution of the work in progress, if any. */
export function currentCostAttribution(): CostAttribution | undefined {
    return storage.getStore();
}
