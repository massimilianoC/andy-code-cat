import { ARCADE_STATE_LIMITS, arcadeStateValueBytes, type ArcadeStateEntryDto, type ArcadeStateListDto, type ArcadeStateValueDto } from "@andy-code-cat/contracts";
import type { ArcadeStateEntry, ArcadeStateScope } from "../../domain/entities/ArcadeState";
import type { ArcadeStateRepository } from "../../domain/repositories/ArcadeStateRepository";

function refusal(statusCode: number, code: string, message: string): Error {
    return Object.assign(new Error(message), { statusCode, code, userMessage: message });
}

function toEntryDto(entry: ArcadeStateEntry): ArcadeStateEntryDto {
    return { key: entry.key, revision: entry.revision, sizeBytes: entry.sizeBytes, updatedAt: entry.updatedAt.toISOString() };
}

/**
 * The player's saves for one game (PROJECT_DATA_STORE.md phase D2, policy `player_own`): the scope
 * carries the player resolved from the JWT, so a player only ever reads and writes their own keys.
 * Every refusal has its own code; nothing is overwritten without the revision that was read.
 */
export class ManageArcadeState {
    constructor(private readonly repository: ArcadeStateRepository) { }

    async list(scope: ArcadeStateScope): Promise<ArcadeStateListDto> {
        const entries = await this.repository.listKeys(scope);
        return { entries: entries.map(toEntryDto), limits: { ...ARCADE_STATE_LIMITS } };
    }

    async load(scope: ArcadeStateScope, key: string): Promise<ArcadeStateValueDto> {
        const entry = await this.repository.get(scope, key);
        if (!entry) throw refusal(404, "STATE_NOT_FOUND", "Nothing is saved under this key.");
        return { ...toEntryDto(entry), value: JSON.parse(entry.valueJson) as unknown };
    }

    async save(scope: ArcadeStateScope, key: string, input: { value: unknown; revision: number }): Promise<ArcadeStateEntryDto> {
        const sizeBytes = arcadeStateValueBytes(input.value);
        if (sizeBytes === undefined) throw refusal(400, "STATE_INVALID", "The value must be JSON.");
        if (sizeBytes > ARCADE_STATE_LIMITS.maxValueBytes) {
            throw refusal(413, "STATE_VALUE_TOO_LARGE", `A saved value is limited to ${ARCADE_STATE_LIMITS.maxValueBytes} bytes.`);
        }
        const result = await this.repository.put(scope, key, {
            valueJson: JSON.stringify(input.value),
            sizeBytes,
            revision: input.revision,
            maxKeys: ARCADE_STATE_LIMITS.maxKeysPerPlayer,
        });
        if (result.outcome === "stale") throw refusal(409, "STATE_REVISION_STALE", "This save changed since it was read: load it again.");
        if (result.outcome === "key_limit") {
            throw refusal(409, "STATE_KEY_LIMIT", `A game keeps at most ${ARCADE_STATE_LIMITS.maxKeysPerPlayer} saved keys per player.`);
        }
        return toEntryDto(result.entry);
    }

    async remove(scope: ArcadeStateScope, key: string, revision: number): Promise<void> {
        const result = await this.repository.remove(scope, key, revision);
        if (result === "missing") throw refusal(404, "STATE_NOT_FOUND", "Nothing is saved under this key.");
        if (result === "stale") throw refusal(409, "STATE_REVISION_STALE", "This save changed since it was read: load it again.");
    }
}
