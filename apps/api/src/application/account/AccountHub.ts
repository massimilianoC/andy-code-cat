import { updateMyAccountSchema, type AccountHubDto, type SessionsRevokedDto } from "@andy-code-cat/contracts";
import type { User } from "../../domain/entities/User";
import type { AccountProject } from "../../domain/entities/AccountProject";
import type { AccountProjectRepository } from "../../domain/repositories/AccountProjectRepository";
import type { SessionRepository } from "../../domain/repositories/SessionRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";

export interface AccountHubDependencies {
    users: Pick<UserRepository, "findById" | "updateProfile" | "bumpTokenVersion">;
    accountProjects: Pick<AccountProjectRepository, "ensureForOwner" | "rename">;
    sessions: Pick<SessionRepository, "deleteAllByUserId">;
}

function accountNotFound(): Error {
    return Object.assign(new Error("Account not found"), { statusCode: 404, code: "ACCOUNT_NOT_FOUND" });
}

/** The space's first name: the person's name, else the part of the address before the "@". */
export function defaultAccountProjectName(user: Pick<User, "email" | "firstName" | "lastName">): string {
    const person = [user.firstName, user.lastName].map((part) => part?.trim() ?? "").filter(Boolean).join(" ");
    const name = person || user.email.split("@")[0]?.trim() || user.email;
    return name.slice(0, 80);
}

function toDto(user: User, project: AccountProject): AccountHubDto {
    return {
        user: {
            id: user.id,
            email: user.email,
            ...(user.firstName ? { firstName: user.firstName } : {}),
            ...(user.lastName ? { lastName: user.lastName } : {}),
            emailVerified: user.emailVerified,
            roles: [...user.roles],
            isBlocked: user.isBlocked,
            createdAt: user.createdAt.toISOString(),
        },
        project: { id: project.id, name: project.name, createdAt: project.createdAt.toISOString() },
    };
}

/**
 * The Account Hub's server side (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §4, phase AH1).
 *
 * Authorization is the caller's: `/users/me/account` passes the token's subject, so an account can
 * only ever open its own; `/admin/users/:userId/account` passes any id, and is mounted behind
 * `requireSuperAdmin` like every `/admin` route. Opening creates the account project when it does
 * not exist yet (lazily, for every account that existed before AH1).
 */
export class AccountHub {
    constructor(private readonly deps: AccountHubDependencies) {}

    async open(userId: string): Promise<AccountHubDto> {
        const user = await this.deps.users.findById(userId);
        if (!user) throw accountNotFound();
        const project = await this.deps.accountProjects.ensureForOwner(userId, defaultAccountProjectName(user));
        return toDto(user, project);
    }

    /** The owner's own edits: the space's name (Info) and the person's name (Profilo). */
    async update(userId: string, rawInput: unknown): Promise<AccountHubDto> {
        const input = updateMyAccountSchema.parse(rawInput);
        const before = await this.open(userId);
        if (input.firstName !== undefined || input.lastName !== undefined) {
            const updated = await this.deps.users.updateProfile(userId, {
                ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
                ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
            });
            if (!updated) throw accountNotFound();
        }
        if (input.name !== undefined && input.name !== before.project.name) {
            if (!(await this.deps.accountProjects.rename(userId, input.name))) throw accountNotFound();
        }
        return this.open(userId);
    }

    /**
     * "Esci da tutti i dispositivi": every access and refresh token issued so far is refused (the
     * account's `tokenVersion` rises) and every session ends, as a password change does.
     */
    async revokeSessions(targetUserId: string, callerUserId: string): Promise<SessionsRevokedDto> {
        if ((await this.deps.users.bumpTokenVersion(targetUserId)) === null) throw accountNotFound();
        await this.deps.sessions.deleteAllByUserId(targetUserId);
        return { revoked: true, reauthRequired: targetUserId === callerUserId };
    }
}
