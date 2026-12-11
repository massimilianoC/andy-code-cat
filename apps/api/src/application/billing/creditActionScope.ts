/**
 * The user action a paid call belongs to (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rule 8, §10.2),
 * carried along the work like the cost attribution and the ambient spend budget.
 *
 * An entry point of a paid user action runs its work inside `runInCreditAction(feature, work)`. The
 * scope costs nothing by itself: no read, no write. The provider gateway opens the scope's credit
 * action lazily, at the first attempt of a **prepaid** account, and every later attempt of that
 * account inside the scope shares its hold; the scope closes what it opened when the work ends.
 * An `unlimited` account never opens anything.
 *
 * A scope inside a scope joins the outer one (a Vibe run's generation is part of the run's action).
 * An attempt outside any scope, or after its scope ended (work that outlives the request), gets an
 * action of its own for that attempt alone.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { CreditAction } from "./CreditHolds";

export interface CreditActionScope {
    feature: string;
    /** The action's id when the entry point names one (a background run's). */
    actionId?: string;
    ref?: Record<string, string>;
    /** The actions opened in this scope, one per paying account. */
    readonly opened: Map<string, Promise<CreditAction>>;
    ended: boolean;
}

const storage = new AsyncLocalStorage<CreditActionScope>();

/** Runs `work` as one paid user action; nested calls join the outer action. */
export async function runInCreditAction<T>(
    feature: string,
    work: () => Promise<T>,
    options: { actionId?: string; ref?: Record<string, string> } = {},
): Promise<T> {
    if (storage.getStore()) return work();
    const scope: CreditActionScope = { feature, ...options, opened: new Map(), ended: false };
    try {
        return await storage.run(scope, work);
    } finally {
        scope.ended = true;
        await closeScope(scope);
    }
}

/** The scope of the work in progress, if any (ended scopes are still returned: check `ended`). */
export function currentCreditActionScope(): CreditActionScope | undefined {
    return storage.getStore();
}

async function closeScope(scope: CreditActionScope): Promise<void> {
    const actions = await Promise.allSettled([...scope.opened.values()]);
    await Promise.all(actions.map(async (settled) => {
        if (settled.status !== "fulfilled") return;
        await settled.value.close().catch((error: unknown) => {
            console.warn("[credit-action] close failed; the sweeper will release the hold", {
                actionId: settled.value.id, error: error instanceof Error ? error.message : String(error),
            });
        });
    }));
}
