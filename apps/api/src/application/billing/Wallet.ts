/**
 * The wallet of C1 minimal (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.5): no lots, no reservation.
 *
 * balance(account) = Σ credit movements − Σ `creditsMicro` of the account's ledger rows with
 * `charge: true`. Two aggregations, no cache. Movements are append-only and idempotent on the
 * caller's `movementId`. Expiry is recorded on each movement and not enforced.
 */
import { RESERVED_MOVEMENT_KEY } from "@andy-code-cat/contracts";
import {
    addDays,
    addYears,
    assertMovementSign,
    CreditMovementError,
    type CreditMovement,
    type CreditMovementKind,
} from "../../domain/billing/CreditMovement";
import {
    cancelAmount,
    cancelMovementId,
    cancelStep,
    grantChainState,
    isCancellableGrant,
    restoreMovementId,
    restoreStep,
    type CreditCancelScope,
    type GrantChainState,
} from "../../domain/billing/GrantChain";
import { microCredits, type MicroCredits } from "../../domain/billing/Money";
import type { CreditMovementRepository } from "../../domain/repositories/CreditMovementRepository";
import type { ICostTransactionRepository } from "../../domain/repositories/ICostTransactionRepository";

export interface WalletDeps {
    movements: CreditMovementRepository;
    ledger: Pick<ICostTransactionRepository, "sumChargedCreditsMicro">;
    now(): Date;
    /** `PAID_CREDIT_VALIDITY_YEARS` (default 100): the recorded expiry of paid credit. */
    paidCreditValidityYears: number;
    /**
     * Called once for each movement this wallet appends (never for a replay that found it stored):
     * the prepaid cache follows it with one `$inc` (C2, §10.1). Must not throw.
     */
    onMovement?(accountId: string, amount: MicroCredits): Promise<void>;
}

export interface WalletBalance {
    balance: MicroCredits;
    credited: MicroCredits;
    charged: MicroCredits;
}

export interface GrantInput {
    accountId: string;
    movementId: string;
    kind: CreditMovementKind;
    amount: MicroCredits;
    note?: string;
    /** A validity shorter than the paid-credit one (grants); recorded, not enforced. */
    validityDays?: number;
    createdByUserId?: string;
    source: CreditMovement["source"];
}

export class IdempotencyKeyReusedError extends Error {
    readonly statusCode = 409;
    readonly code = "IDEMPOTENCY_KEY_REUSED";
    readonly userMessage = "Questa operazione è già stata registrata con dati diversi: ricarica la pagina e riprova.";
    constructor(movementId: string) {
        super(`Movement ${movementId} exists with a different account, kind or amount`);
        this.name = "IdempotencyKeyReusedError";
    }
}

export interface CancelGrantInput {
    accountId: string;
    grantId: string;
    /** The cancel's number: the grant's cancels so far + 1 (from the view the superadmin acted on). */
    cycle: number;
    scope: CreditCancelScope;
    note?: string;
    createdByUserId: string;
}

export interface RestoreGrantInput {
    accountId: string;
    grantId: string;
    /** The number of the cancel being undone (the grant's cancels). */
    cycle: number;
    note?: string;
    createdByUserId: string;
}

export interface ChainActionResult {
    movement: CreditMovement;
    /** False when this cycle's cancel or restore was already recorded (a double click, a retry). */
    created: boolean;
    grant: CreditMovement;
    state: GrantChainState;
}

function grantError(statusCode: number, code: string, message: string, userMessage: string): Error {
    return Object.assign(new Error(message), { statusCode, code, userMessage });
}

const STATE_CHANGED = () => grantError(409, "CREDIT_GRANT_STATE_CHANGED", "The grant's state changed since the view was read",
    "Lo stato dell'accredito è cambiato nel frattempo: ricarica la pagina.");

/** Whether `movement` is step `step` of grant `grantId`'s chain (a cancel or restore adjustment). */
function isChainStep(movement: CreditMovement, grantId: string, step: number): boolean {
    return movement.kind === "adjustment" && movement.chainOf === grantId && movement.chainStep === step;
}

export class Wallet {
    /**
     * Cancels and restores of one account run one at a time in this process: two "unspent part"
     * cancels of different grants would otherwise both read the same leftover balance and take it
     * twice. (Calls charged meanwhile, or another process, can still interleave: see §9.5.)
     */
    private readonly chainQueues = new Map<string, Promise<unknown>>();

    constructor(private readonly deps: WalletDeps) { }

    private serialised<T>(accountId: string, work: () => Promise<T>): Promise<T> {
        const previous = this.chainQueues.get(accountId) ?? Promise.resolve();
        const run = previous.then(work);
        const tail = run.then(() => undefined, () => undefined);
        this.chainQueues.set(accountId, tail);
        void tail.then(() => { if (this.chainQueues.get(accountId) === tail) this.chainQueues.delete(accountId); });
        return run;
    }

    async balance(accountId: string): Promise<WalletBalance> {
        const [credited, charged] = await Promise.all([
            this.deps.movements.sumByAccount(accountId),
            this.deps.ledger.sumChargedCreditsMicro(accountId),
        ]);
        return { balance: microCredits(credited - charged), credited, charged };
    }

    /** Appends one movement; the same `movementId` again returns the stored one (`created: false`). */
    async grant(input: GrantInput): Promise<{ movement: CreditMovement; created: boolean }> {
        assertMovementSign(input.kind, input.amount);
        if (!input.movementId.trim()) {
            throw new CreditMovementError("CREDIT_MOVEMENT_ID_MISSING", "movementId is required", "Manca la chiave dell'operazione.");
        }
        if (RESERVED_MOVEMENT_KEY.test(input.movementId)) {
            // The chain's keys: a grant under one would sit on a cancel's or restore's place.
            throw new CreditMovementError("CREDIT_MOVEMENT_ID_RESERVED", `movementId ${input.movementId} is reserved`, "Chiave dell'operazione riservata.");
        }
        const now = this.deps.now();
        const paidExpiry = addYears(now, this.deps.paidCreditValidityYears);
        const requested = input.validityDays !== undefined ? addDays(now, input.validityDays) : paidExpiry;
        // A grant may be given a shorter validity, never a longer one than paid credit.
        const expiresAt = requested.getTime() < paidExpiry.getTime() ? requested : paidExpiry;
        const result = await this.deps.movements.append({
            movementId: input.movementId,
            accountId: input.accountId,
            kind: input.kind,
            amountMicroCredits: input.amount,
            expiresAt,
            ...(input.note ? { note: input.note } : {}),
            createdAt: now,
            ...(input.createdByUserId ? { createdByUserId: input.createdByUserId } : {}),
            source: input.source,
        });
        if (!result.created) {
            const stored = result.movement;
            if (stored.accountId !== input.accountId || stored.kind !== input.kind || stored.amountMicroCredits !== input.amount) {
                throw new IdempotencyKeyReusedError(input.movementId);
            }
        } else {
            await this.deps.onMovement?.(input.accountId, input.amount);
        }
        return result;
    }

    movements(accountId: string, limit = 200): Promise<CreditMovement[]> {
        return this.deps.movements.listByAccount(accountId, limit);
    }

    /** The state of each cancellable grant among `movements`, by grant id. */
    async grantStates(movements: readonly CreditMovement[]): Promise<Map<string, GrantChainState>> {
        const grants = movements.filter(isCancellableGrant);
        const chains = await this.deps.movements.listChains(grants.map((grant) => grant.movementId));
        return new Map(grants.map((grant) => [grant.movementId, grantChainState(grant.movementId, chains)]));
    }

    private async cancellableGrant(accountId: string, grantId: string): Promise<{ grant: CreditMovement; state: GrantChainState }> {
        const grant = await this.deps.movements.findById(grantId);
        if (!grant || grant.accountId !== accountId) {
            throw grantError(404, "CREDIT_GRANT_NOT_FOUND", `No grant ${grantId} on this account`, "Accredito non trovato.");
        }
        if (!isCancellableGrant(grant)) {
            throw grantError(400, "CREDIT_GRANT_NOT_CANCELLABLE", `Movement ${grantId} is not a grant made by hand`,
                "Si può annullare solo un accredito fatto a mano dal superadmin.");
        }
        return { grant, state: grantChainState(grantId, await this.deps.movements.listChains([grantId])) };
    }

    /**
     * Cancels a live grant (GrantChain.ts): a negative adjustment `cancel:<grant>:<cycle>`. The same
     * cycle again returns the stored cancel (`created: false`); any other transition is refused.
     */
    cancelGrant(input: CancelGrantInput): Promise<ChainActionResult> {
        return this.serialised(input.accountId, () => this.cancelGrantNow(input));
    }

    private async cancelGrantNow(input: CancelGrantInput): Promise<ChainActionResult> {
        const { grant, state } = await this.cancellableGrant(input.accountId, input.grantId);
        const id = cancelMovementId(grant.movementId, input.cycle);
        if (input.cycle <= state.cancels) {
            // This cycle's cancel exists: a replay, unless it was restored since (or the view was stale).
            if (input.cycle !== state.cancels || state.restores >= input.cycle) throw STATE_CHANGED();
            const stored = await this.deps.movements.findById(id);
            if (!stored || !isChainStep(stored, grant.movementId, cancelStep(input.cycle))) throw STATE_CHANGED();
            return { movement: stored, created: false, grant, state };
        }
        if (input.cycle !== state.cancels + 1) throw STATE_CHANGED();
        if (state.state === "cancelled") {
            throw grantError(409, "CREDIT_GRANT_ALREADY_CANCELLED", `Grant ${grant.movementId} is cancelled`, "L'accredito è già annullato.");
        }
        const amount = cancelAmount(grant.amountMicroCredits, (await this.balance(input.accountId)).balance, input.scope);
        if (amount <= 0n) {
            throw grantError(409, "CREDIT_NOTHING_TO_CANCEL", `Nothing left of grant ${grant.movementId}`,
                "Il credito di questo accredito è già stato speso: per toglierlo comunque scegli «tutto».");
        }
        return this.appendChainStep(grant, {
            movementId: id,
            accountId: input.accountId,
            kind: "adjustment",
            amountMicroCredits: microCredits(-amount),
            expiresAt: grant.expiresAt,
            ...(input.note ? { note: input.note } : {}),
            createdAt: this.deps.now(),
            createdByUserId: input.createdByUserId,
            source: "superadmin",
            cancelsMovementId: grant.movementId,
            chainOf: grant.movementId,
            chainStep: cancelStep(input.cycle),
            cancelScope: input.scope,
        });
    }

    /**
     * Restores a cancelled grant: a positive adjustment `restore:<grant>:<cycle>` giving back exactly
     * what cancel `cycle` took. The same cycle again returns the stored restore (`created: false`).
     */
    restoreGrant(input: RestoreGrantInput): Promise<ChainActionResult> {
        return this.serialised(input.accountId, () => this.restoreGrantNow(input));
    }

    private async restoreGrantNow(input: RestoreGrantInput): Promise<ChainActionResult> {
        const { grant, state } = await this.cancellableGrant(input.accountId, input.grantId);
        const id = restoreMovementId(grant.movementId, input.cycle);
        if (input.cycle <= state.restores) {
            // A replay, unless the grant was cancelled again since (or the view was stale).
            if (input.cycle !== state.restores || state.cancels > input.cycle) throw STATE_CHANGED();
            const stored = await this.deps.movements.findById(id);
            if (!stored || !isChainStep(stored, grant.movementId, restoreStep(input.cycle))) throw STATE_CHANGED();
            return { movement: stored, created: false, grant, state };
        }
        if (state.state !== "cancelled" || !state.activeCancel) {
            throw grantError(409, "CREDIT_GRANT_NOT_CANCELLED", `Grant ${grant.movementId} is not cancelled`,
                "L'accredito non è annullato: non c'è niente da ripristinare.");
        }
        if (input.cycle !== state.cancels) throw STATE_CHANGED();
        return this.appendChainStep(grant, {
            movementId: id,
            accountId: input.accountId,
            kind: "adjustment",
            amountMicroCredits: microCredits(-state.activeCancel.amountMicroCredits),
            expiresAt: grant.expiresAt,
            ...(input.note ? { note: input.note } : {}),
            createdAt: this.deps.now(),
            createdByUserId: input.createdByUserId,
            source: "superadmin",
            restoresMovementId: state.activeCancel.movementId,
            chainOf: grant.movementId,
            chainStep: restoreStep(input.cycle),
        });
    }

    private async appendChainStep(grant: CreditMovement, movement: CreditMovement): Promise<ChainActionResult> {
        let result: { movement: CreditMovement; created: boolean };
        try {
            result = await this.deps.movements.append(movement);
        } catch (error) {
            // Another movement holds this step of the chain (unique index): the state moved on.
            if ((error as { code?: unknown } | null)?.code === 11000) throw STATE_CHANGED();
            throw error;
        }
        // An existing movement under this key must be this very step, not something else stored
        // under the same id (a grant written with a chain key before such keys were refused).
        if (!result.created && !isChainStep(result.movement, grant.movementId, movement.chainStep!)) {
            throw grantError(409, "CREDIT_CHAIN_KEY_TAKEN", `Movement ${movement.movementId} exists and is not this chain step`,
                "Questo accredito non si può annullare o ripristinare da qui: la sua chiave è occupata da un altro movimento. Contatta lo sviluppo.");
        }
        if (result.created) await this.deps.onMovement?.(movement.accountId, movement.amountMicroCredits);
        const chain = await this.deps.movements.listChains([grant.movementId]);
        return { ...result, grant, state: grantChainState(grant.movementId, chain) };
    }
}
