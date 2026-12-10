/**
 * The process's spend control (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9): one spend-mode cache, one
 * wallet, one gate, shared by the provider gateway and the routes that change a mode, so a change
 * made here is enforced by this process from the next call.
 *
 * Built on first use, like `CostTransactionService.instance`; tests install their own with `configure`.
 */
import { env } from "../../config";
import { flagWarning } from "../../configFlags";
import { MongoCostTransactionRepository } from "../../infra/repositories/MongoCostTransactionRepository";
import { MongoCreditMovementRepository } from "../../infra/repositories/MongoCreditMovementRepository";
import { MongoSpendModeRepository } from "../../infra/repositories/MongoSpendModeRepository";
import { MongoUserRepository } from "../../infra/repositories/MongoUserRepository";
import { MongoPlatformConfigRepository } from "../../infra/repositories/MongoPlatformConfigRepository";
import { AdminAuditLogger } from "../services/AdminAuditLogger";
import { AccountCredits } from "./AccountCredits";
import { SpendGate } from "./SpendGate";
import { SpendModes } from "./SpendModes";
import { adminDefaultSpendModeReader } from "./billingSettings";
import { Wallet } from "./Wallet";

export interface SpendControlParts {
    modes: SpendModes;
    wallet: Wallet;
    gate: SpendGate;
    credits: AccountCredits;
}

let instance: SpendControlParts | null = null;

function build(): SpendControlParts {
    const platformConfig = new MongoPlatformConfigRepository();
    const modes = new SpendModes({
        repository: new MongoSpendModeRepository(),
        forcePrepaid: env.spendEnforcementForcePrepaid,
        clock: () => Date.now(),
        environmentDefault: env.DEFAULT_SPEND_MODE,
        adminDefault: adminDefaultSpendModeReader(platformConfig),
    });
    const wallet = new Wallet({
        movements: new MongoCreditMovementRepository(),
        ledger: new MongoCostTransactionRepository(),
        now: () => new Date(),
        paidCreditValidityYears: env.PAID_CREDIT_VALIDITY_YEARS,
    });
    const gate = new SpendGate({ modes, balance: async (accountId) => (await wallet.balance(accountId)).balance });
    const credits = new AccountCredits({
        users: new MongoUserRepository(),
        modes,
        wallet,
        audit: (entry) => AdminAuditLogger.instance.emitAsync(entry),
    });
    return { modes, wallet, gate, credits };
}

export function spendControl(): SpendControlParts {
    if (!instance) instance = build();
    return instance;
}

/** Replaces the process's spend control (tests); `null` rebuilds the default on next use. */
export function configureSpendControl(parts: SpendControlParts | null): void {
    instance = parts;
}

/** The boot line of the API and the worker: loud while the kill switch is on. */
export function logSpendEnforcement(processName: string): void {
    // A misspelt kill switch is read as off: say so loudly. (An unknown DEFAULT_SPEND_MODE does not
    // get this far: config.ts refuses to boot with it, a money default is never guessed.)
    const misspelt = flagWarning("SPEND_ENFORCEMENT_FORCE_PREPAID", env.SPEND_ENFORCEMENT_FORCE_PREPAID);
    if (misspelt) console.warn(`[${processName}] !!! ${misspelt} !!!`);
    if (env.DEFAULT_SPEND_MODE === "prepaid") {
        console.info(`[${processName}] DEFAULT_SPEND_MODE=prepaid: accounts without a mode of their own are prepaid unless the superadmin sets another default.`);
    }
    if (env.spendEnforcementForcePrepaid) {
        console.warn(
            `[${processName}] !!! SPEND_ENFORCEMENT_FORCE_PREPAID=true: every unlimited account is enforced as PREPAID; `
            + "accounts without service credit are refused paid calls. Blocked accounts stay blocked. !!!",
        );
    }
}
