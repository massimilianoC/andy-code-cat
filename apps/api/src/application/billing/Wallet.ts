/**
 * The wallet of C1 minimal (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.5): no lots, no reservation.
 *
 * balance(account) = Σ credit movements − Σ `creditsMicro` of the account's ledger rows with
 * `charge: true`. Two aggregations, no cache. Movements are append-only and idempotent on the
 * caller's `movementId`. Expiry is recorded on each movement and not enforced.
 */
import {
    addDays,
    addYears,
    assertMovementSign,
    CreditMovementError,
    type CreditMovement,
    type CreditMovementKind,
} from "../../domain/billing/CreditMovement";
import { microCredits, type MicroCredits } from "../../domain/billing/Money";
import type { CreditMovementRepository } from "../../domain/repositories/CreditMovementRepository";
import type { ICostTransactionRepository } from "../../domain/repositories/ICostTransactionRepository";

export interface WalletDeps {
    movements: CreditMovementRepository;
    ledger: Pick<ICostTransactionRepository, "sumChargedCreditsMicro">;
    now(): Date;
    /** `PAID_CREDIT_VALIDITY_YEARS` (default 100): the recorded expiry of paid credit. */
    paidCreditValidityYears: number;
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

export class Wallet {
    constructor(private readonly deps: WalletDeps) { }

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
        }
        return result;
    }

    movements(accountId: string, limit = 200): Promise<CreditMovement[]> {
        return this.deps.movements.listByAccount(accountId, limit);
    }
}
