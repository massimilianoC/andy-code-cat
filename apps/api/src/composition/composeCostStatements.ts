/**
 * The one wiring of monthly cost statements (MONTHLY_BILLING_SPEC.md B1): the use case read by the
 * routes, and the closer the worker runs on a timer.
 */
import { CostStatements } from "../application/cost/statements/CostStatements";
import { CloseCostStatements } from "../application/cost/statements/CloseCostStatements";
import { costStatementSettingsReader } from "../application/cost/statements/costStatementSettings";
import { MongoCostTransactionRepository } from "../infra/repositories/MongoCostTransactionRepository";
import { MongoCostMonthlyStatementRepository } from "../infra/repositories/MongoCostMonthlyStatementRepository";
import { MongoProjectNameDirectory } from "../infra/repositories/MongoProjectNameDirectory";
import { MongoUserRepository } from "../infra/repositories/MongoUserRepository";
import { MongoPlatformConfigRepository } from "../infra/repositories/MongoPlatformConfigRepository";
import { composeEmailQueue } from "./composeEmail";

export function composeCostStatements(): CostStatements {
    return new CostStatements({
        ledger: new MongoCostTransactionRepository(),
        statements: new MongoCostMonthlyStatementRepository(),
        users: new MongoUserRepository(),
        names: new MongoProjectNameDirectory(),
    });
}

export function composeCostStatementCloser(): CloseCostStatements {
    return new CloseCostStatements({
        statementsUseCase: composeCostStatements(),
        ledger: new MongoCostTransactionRepository(),
        statements: new MongoCostMonthlyStatementRepository(),
        settings: costStatementSettingsReader(new MongoPlatformConfigRepository()),
        email: composeEmailQueue(),
    });
}
