import { z } from "zod";

/**
 * The Account Hub (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §4, phase AH1): the account's project
 * (a project of kind `account`, one per user) and what the user record shows next to it.
 */

/** The account project as the Hub shows it. It has no artifact: no versions, no publication. */
export interface AccountProjectDto {
    id: string;
    name: string;
    createdAt: string;
}

/** The person behind the account (the `User` record): never part of the project. */
export interface AccountUserDto {
    id: string;
    email: string;
    firstName?: string;
    lastName?: string;
    emailVerified: boolean;
    roles: string[];
    isBlocked: boolean;
    createdAt: string;
}

/** `GET /v1/users/me/account` and, for the superadmin, `GET /v1/admin/users/:userId/account`. */
export interface AccountHubDto {
    user: AccountUserDto;
    project: AccountProjectDto;
}

const personName = z.string().trim().max(100);

/**
 * `PATCH /v1/users/me/account`: the space's name (Info) and the person's name (Profilo). The e-mail
 * is not here: changing it needs a verification flow SP1 does not have (§9.1, Profilo).
 */
export const updateMyAccountSchema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    firstName: personName.optional(),
    lastName: personName.optional(),
}).strict().refine((input) => Object.values(input).some((value) => value !== undefined), { message: "Nothing to update" });

export type UpdateMyAccountInput = z.infer<typeof updateMyAccountSchema>;

/** `POST /v1/users/me/sessions/revoke` and the superadmin's `POST /v1/admin/users/:userId/sessions/revoke`. */
export interface SessionsRevokedDto {
    revoked: true;
    /** The caller's own tokens are among the revoked ones: sign in again. */
    reauthRequired: boolean;
}
