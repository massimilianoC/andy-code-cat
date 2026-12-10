/**
 * Spend modes and credit, as the superadmin and the customer see them (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §9.7). The account is the user that pays.
 */
import type {
    AdminAccountCreditsDto,
    AdminCancelCreditRequest,
    AdminRestoreCreditRequest,
    AdminGrantCreditsRequest,
    AdminGrantCreditsResultDto,
    CreditMovementDto,
    MyCreditsDto,
} from "@andy-code-cat/contracts";
import type { CreditMovement } from "../../domain/billing/CreditMovement";
import type { GrantChainState } from "../../domain/billing/GrantChain";
import { MoneyFormatError, parseAmountToMicroCredits, type MicroCredits } from "../../domain/billing/Money";
import type { SpendMode } from "../../domain/billing/SpendMode";
import type { AdminAuditLog } from "../../domain/entities/AdminAuditLog";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { SpendModes } from "./SpendModes";
import type { Wallet } from "./Wallet";

/** How many movements the views list (newest first). */
export const CREDIT_MOVEMENTS_LISTED = 200;

export interface AccountCreditsDeps {
    users: Pick<UserRepository, "findById">;
    modes: Pick<SpendModes, "stored" | "resolve" | "effective" | "set" | "forcePrepaid">;
    wallet: Pick<Wallet, "balance" | "grant" | "movements" | "grantStates" | "cancelGrant" | "restoreGrant">;
    /** Awaited: a money action is not answered before its audit entry is written (or the failure logged). */
    audit(entry: Omit<AdminAuditLog, "id" | "createdAt">): Promise<unknown>;
}

function amount(value: MicroCredits): string {
    return value.toString();
}

function linkOf(movement: CreditMovement): CreditMovementDto["link"] {
    if (movement.cancelsMovementId) return "cancel";
    if (movement.restoresMovementId) return "restore";
    return undefined;
}

function grantDto(state: GrantChainState): NonNullable<CreditMovementDto["grant"]> {
    return {
        state: state.state,
        cancels: state.cancels,
        restores: state.restores,
        ...(state.activeCancel ? { cancelledMicroCredits: (-state.activeCancel.amountMicroCredits).toString() } : {}),
    };
}

function movementDto(movement: CreditMovement, state?: GrantChainState): CreditMovementDto {
    const link = linkOf(movement);
    return {
        movementId: movement.movementId,
        kind: movement.kind,
        amountMicroCredits: amount(movement.amountMicroCredits),
        expiresAt: movement.expiresAt.toISOString(),
        createdAt: movement.createdAt.toISOString(),
        ...(movement.note ? { note: movement.note } : {}),
        ...(movement.createdByUserId ? { createdByUserId: movement.createdByUserId } : {}),
        ...(link ? { link } : {}),
        ...(movement.cancelsMovementId ? { cancelsMovementId: movement.cancelsMovementId } : {}),
        ...(movement.restoresMovementId ? { restoresMovementId: movement.restoresMovementId } : {}),
        ...(movement.cancelScope ? { cancelScope: movement.cancelScope } : {}),
        ...(state ? { grant: grantDto(state) } : {}),
    };
}

export function accountNotFoundError(): Error {
    return Object.assign(new Error("User not found"), { statusCode: 404, code: "USER_NOT_FOUND", userMessage: "Utente non trovato." });
}

export class AccountCredits {
    constructor(private readonly deps: AccountCreditsDeps) { }

    /** The account id from the request, resolved against the users before anything is read or written. */
    private async resolveAccount(accountId: string): Promise<string> {
        const user = await this.deps.users.findById(accountId);
        if (!user) throw accountNotFoundError();
        return user.id;
    }

    async adminView(accountId: string): Promise<AdminAccountCreditsDto> {
        const id = await this.resolveAccount(accountId);
        const [resolved, balance, movements] = await Promise.all([
            this.deps.modes.resolve(id),
            this.deps.wallet.balance(id),
            this.deps.wallet.movements(id, CREDIT_MOVEMENTS_LISTED),
        ]);
        const states = await this.deps.wallet.grantStates(movements);
        return {
            accountId: id,
            storedMode: resolved.stored,
            effectiveMode: resolved.mode,
            modeSource: resolved.source,
            installationDefaultMode: resolved.installationDefault.mode,
            installationDefaultSource: resolved.installationDefault.source,
            forcePrepaid: this.deps.modes.forcePrepaid,
            balanceMicroCredits: amount(balance.balance),
            creditedMicroCredits: amount(balance.credited),
            chargedMicroCredits: amount(balance.charged),
            movements: movements.map((movement) => movementDto(movement, states.get(movement.movementId))),
        };
    }

    /** Cancels a grant (reversible soft delete, §9.5); audited when a movement is written. */
    async adminCancelGrant(accountId: string, grantId: string, request: AdminCancelCreditRequest, actorUserId: string): Promise<AdminGrantCreditsResultDto> {
        const id = await this.resolveAccount(accountId);
        const scope = request.scope ?? "unspent";
        const result = await this.deps.wallet.cancelGrant({
            accountId: id,
            grantId,
            cycle: request.cycle,
            scope,
            ...(request.note ? { note: request.note } : {}),
            createdByUserId: actorUserId,
        });
        if (result.created) {
            await this.audit({
                actorUserId,
                action: "admin_cancelled_credit",
                targetUserId: id,
                metadata: { grantId, movementId: result.movement.movementId, cycle: request.cycle, scope, amountMicroCredits: amount(result.movement.amountMicroCredits) },
            });
        }
        const balance = await this.deps.wallet.balance(id);
        return { movement: movementDto(result.movement), created: result.created, balanceMicroCredits: amount(balance.balance) };
    }

    /** Restores a cancelled grant (§9.5); audited when a movement is written. */
    async adminRestoreGrant(accountId: string, grantId: string, request: AdminRestoreCreditRequest, actorUserId: string): Promise<AdminGrantCreditsResultDto> {
        const id = await this.resolveAccount(accountId);
        const result = await this.deps.wallet.restoreGrant({
            accountId: id,
            grantId,
            cycle: request.cycle,
            ...(request.note ? { note: request.note } : {}),
            createdByUserId: actorUserId,
        });
        if (result.created) {
            await this.audit({
                actorUserId,
                action: "admin_restored_credit",
                targetUserId: id,
                metadata: { grantId, movementId: result.movement.movementId, cycle: request.cycle, amountMicroCredits: amount(result.movement.amountMicroCredits) },
            });
        }
        const balance = await this.deps.wallet.balance(id);
        return { movement: movementDto(result.movement), created: result.created, balanceMicroCredits: amount(balance.balance) };
    }

    async adminSetMode(accountId: string, mode: SpendMode, actorUserId: string): Promise<AdminAccountCreditsDto> {
        const id = await this.resolveAccount(accountId);
        const previous = await this.deps.modes.stored(id);
        await this.deps.modes.set(id, mode, actorUserId);
        await this.audit({
            actorUserId,
            action: "admin_set_spend_mode",
            targetUserId: id,
            metadata: { from: previous ?? "installation default (no record)", to: mode },
        });
        return this.adminView(id);
    }

    async adminGrant(accountId: string, request: AdminGrantCreditsRequest, actorUserId: string): Promise<AdminGrantCreditsResultDto> {
        const id = await this.resolveAccount(accountId);
        let value: MicroCredits;
        try {
            value = parseAmountToMicroCredits(request.amount);
        } catch (error) {
            if (error instanceof MoneyFormatError) {
                throw Object.assign(new Error(error.message), {
                    statusCode: 400,
                    code: "CREDIT_AMOUNT_INVALID",
                    userMessage: request.amount.unit === "eur" ? "Importo in euro non valido (al massimo due decimali)." : "Importo in crediti non valido.",
                });
            }
            throw error;
        }
        const { movement, created } = await this.deps.wallet.grant({
            accountId: id,
            movementId: request.movementId,
            kind: request.kind,
            amount: value,
            ...(request.note ? { note: request.note } : {}),
            ...(request.validityDays !== undefined ? { validityDays: request.validityDays } : {}),
            createdByUserId: actorUserId,
            source: "superadmin",
        });
        if (created) {
            await this.audit({
                actorUserId,
                action: "admin_granted_credits",
                targetUserId: id,
                metadata: {
                    movementId: movement.movementId,
                    kind: movement.kind,
                    amountMicroCredits: amount(movement.amountMicroCredits),
                    typed: request.amount,
                },
            });
        }
        const balance = await this.deps.wallet.balance(id);
        return { movement: movementDto(movement), created, balanceMicroCredits: amount(balance.balance) };
    }

    /** The signed-in user's own credits: balance and movements only when the account is prepaid. */
    async myCredits(userId: string): Promise<MyCreditsDto> {
        const mode = await this.deps.modes.effective(userId);
        if (mode !== "prepaid") return { mode };
        const [balance, movements] = await Promise.all([
            this.deps.wallet.balance(userId),
            this.deps.wallet.movements(userId, CREDIT_MOVEMENTS_LISTED),
        ]);
        const states = await this.deps.wallet.grantStates(movements);
        return {
            mode,
            balanceMicroCredits: amount(balance.balance),
            // The customer sees kind, amount and dates; never the superadmin's note or id.
            movements: movements.map((movement) => {
                const link = linkOf(movement);
                const state = states.get(movement.movementId);
                return {
                    movementId: movement.movementId,
                    kind: movement.kind,
                    amountMicroCredits: amount(movement.amountMicroCredits),
                    expiresAt: movement.expiresAt.toISOString(),
                    createdAt: movement.createdAt.toISOString(),
                    ...(link ? { link } : {}),
                    ...(state ? { grantState: state.state } : {}),
                };
            }),
        };
    }

    private async audit(entry: Omit<AdminAuditLog, "id" | "createdAt">): Promise<void> {
        try {
            await this.deps.audit(entry);
        } catch (error) {
            // The movement or the mode is the record; a lost audit entry is logged loudly, not hidden.
            console.error("[AccountCredits] audit entry not written", { action: entry.action, targetUserId: entry.targetUserId, error });
        }
    }
}
