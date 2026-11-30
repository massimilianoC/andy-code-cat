/**
 * The platform defaults for a project's forms (application/forms/defaultFormSettings.ts), from the
 * owner's account and the app's public https origin.
 */
import { env } from "../config";
import { appHttpsOrigin, defaultFormSettingsFor } from "../application/forms/defaultFormSettings";
import type { ProjectFormSettings } from "../domain/entities/Project";
import { MongoUserRepository } from "../infra/repositories/MongoUserRepository";

export function composeDefaultFormSettings(): (userId: string) => Promise<ProjectFormSettings | null> {
    const users = new MongoUserRepository();
    const origin = appHttpsOrigin(env.CORS_ORIGIN);
    return async (userId) => {
        const owner = await users.findById(userId);
        return owner ? defaultFormSettingsFor(owner, origin) : null;
    };
}
