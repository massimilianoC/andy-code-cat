import { DEFAULT_COST_STATEMENT_SETTINGS, type CostStatementSettings } from "@andy-code-cat/contracts";
import type { PlatformConfig } from "../../../domain/entities/PlatformConfig";
import type { PlatformConfigRepository } from "../../../domain/repositories/PlatformConfigRepository";

/** The superadmin's statement settings (PlatformConfig.costStatements); absent fields take the defaults (e-mail off). */
export function resolveCostStatementSettings(config: Pick<PlatformConfig, "costStatements"> | null | undefined): CostStatementSettings {
    return { ...DEFAULT_COST_STATEMENT_SETTINGS, ...(config?.costStatements ?? {}) };
}

/** Reads the settings at every use, so a superadmin's change applies at the next close without a restart. */
export function costStatementSettingsReader(repository: Pick<PlatformConfigRepository, "get">): () => Promise<CostStatementSettings> {
    return async () => resolveCostStatementSettings(await repository.get());
}
