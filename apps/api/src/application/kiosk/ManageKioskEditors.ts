/**
 * The owner's editors (docs/specs/KIOSK_MODE.md §2, §10.2): accounts that may create and improve
 * items in every kiosk of the owner, within monthly counts set by the owner. An editor is added by
 * the e-mail of an existing account; no account is ever created or invited here.
 */
import {
    KIOSK_MAX_EDITORS_PER_OWNER,
    type AddKioskEditorInput,
    type KioskEditorDto,
    type UpdateKioskEditorInput,
} from "@andy-code-cat/contracts";
import { kioskUsageMonth, kioskUsageOf, type KioskEditorGrant } from "../../domain/entities/Kiosk";
import type { KioskEditorRepository } from "../../domain/repositories/KioskEditorRepository";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import { HttpError } from "../../presentation/http/errors/httpError";

export interface ManageKioskEditorsDependencies {
    editors: KioskEditorRepository;
    users: Pick<UserRepository, "findByEmail" | "findById">;
    now?: () => Date;
}

function editorNotFound(): HttpError {
    return new HttpError("Editor not found", { statusCode: 404, code: "KIOSK_EDITOR_NOT_FOUND" });
}

export class ManageKioskEditors {
    constructor(private readonly deps: ManageKioskEditorsDependencies) { }

    private month(): string {
        return kioskUsageMonth(this.deps.now?.() ?? new Date());
    }

    private toDto(grant: KioskEditorGrant, email: string): KioskEditorDto {
        const month = this.month();
        return {
            userId: grant.editorUserId,
            email,
            monthlyCreations: grant.monthlyCreations,
            monthlyImprovements: grant.monthlyImprovements,
            usage: { month, ...kioskUsageOf(grant, month) },
        };
    }

    async list(ownerUserId: string): Promise<KioskEditorDto[]> {
        const grants = await this.deps.editors.listByOwner(ownerUserId);
        const rows = await Promise.all(grants.map(async (grant) => {
            const user = await this.deps.users.findById(grant.editorUserId).catch(() => null);
            // An account deleted since: its grant is gone with it (DeleteUser); a leftover is not shown.
            return user ? this.toDto(grant, user.email) : null;
        }));
        return rows.filter((row): row is KioskEditorDto => row !== null);
    }

    async add(ownerUserId: string, input: AddKioskEditorInput): Promise<KioskEditorDto> {
        const user = await this.deps.users.findByEmail(input.email);
        if (!user) {
            throw new HttpError("No account with this e-mail", { statusCode: 404, code: "KIOSK_EDITOR_ACCOUNT_NOT_FOUND" });
        }
        if (user.id === ownerUserId) {
            throw new HttpError("The owner is not an editor of their own kiosks", { statusCode: 400, code: "KIOSK_EDITOR_SELF" });
        }
        if (await this.deps.editors.countByOwner(ownerUserId) >= KIOSK_MAX_EDITORS_PER_OWNER) {
            throw new HttpError(`At most ${KIOSK_MAX_EDITORS_PER_OWNER} editors`, { statusCode: 409, code: "KIOSK_EDITORS_LIMIT_REACHED", details: { max: KIOSK_MAX_EDITORS_PER_OWNER } });
        }
        const grant = await this.deps.editors.create({
            ownerUserId,
            editorUserId: user.id,
            monthlyCreations: input.monthlyCreations,
            monthlyImprovements: input.monthlyImprovements,
        });
        return this.toDto(grant, user.email);
    }

    async update(ownerUserId: string, editorUserId: string, input: UpdateKioskEditorInput): Promise<KioskEditorDto> {
        const grant = await this.deps.editors.updateLimits(ownerUserId, editorUserId, input);
        if (!grant) throw editorNotFound();
        const user = await this.deps.users.findById(editorUserId);
        return this.toDto(grant, user?.email ?? "");
    }

    async remove(ownerUserId: string, editorUserId: string): Promise<void> {
        if (!(await this.deps.editors.remove(ownerUserId, editorUserId))) throw editorNotFound();
    }
}
