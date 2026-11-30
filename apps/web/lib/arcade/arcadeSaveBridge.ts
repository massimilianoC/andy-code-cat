/**
 * The Arcade shell's side of `AndyArcade.save/load/remove` (docs/specs/ARCADE_SDK.md "Saves").
 *
 * One bridge per game session. It remembers the revision of every key it has seen, so each write
 * names the revision it read; requests run one at a time, so a game that autosaves twice in a row
 * does not collide with itself. A write refused as stale is answered as stale — never retried
 * blindly over what another tab saved.
 */
import { ARCADE_STATE_ERROR_CODES, type ArcadeStateEntryDto, type ArcadeStateErrorCode, type ArcadeStateListDto, type ArcadeStateValueDto } from "@andy-code-cat/contracts";

export interface ArcadeSaveApi {
    list(): Promise<ArcadeStateListDto>;
    load(key: string): Promise<ArcadeStateValueDto>;
    put(key: string, value: unknown, revision: number): Promise<ArcadeStateEntryDto>;
    remove(key: string, revision: number): Promise<void>;
}

export type ArcadeSaveRequest =
    | { type: "save"; id: string; key: string; value: unknown }
    | { type: "load" | "remove"; id: string; key: string };

export type ArcadeSaveResult =
    | { type: "saveResult"; id: string; ok: true; value?: unknown }
    | { type: "saveResult"; id: string; ok: false; code: ArcadeStateErrorCode };

function codeOf(error: unknown): ArcadeStateErrorCode {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === "string" && (ARCADE_STATE_ERROR_CODES as readonly string[]).includes(code)
        ? code as ArcadeStateErrorCode
        : "STATE_UNAVAILABLE";
}

export class ArcadeSaveBridge {
    private readonly revisions = new Map<string, number>();
    private queue: Promise<unknown>;

    constructor(private readonly api: ArcadeSaveApi) {
        // The keys already saved, so a first save of an existing key names its revision. If this
        // fails, a save of an existing key is answered STATE_REVISION_STALE and the game can load it.
        this.queue = api.list()
            .then((list) => list.entries.forEach((entry) => this.revisions.set(entry.key, entry.revision)))
            .catch(() => undefined);
    }

    handle(request: ArcadeSaveRequest): Promise<ArcadeSaveResult> {
        const run = this.queue.then(() => this.run(request));
        this.queue = run.catch(() => undefined);
        return run;
    }

    private async run(request: ArcadeSaveRequest): Promise<ArcadeSaveResult> {
        const { id, key } = request;
        try {
            if (request.type === "load") {
                const loaded = await this.api.load(key);
                this.revisions.set(key, loaded.revision);
                return { type: "saveResult", id, ok: true, value: loaded.value };
            }
            if (request.type === "save") {
                const saved = await this.api.put(key, request.value, this.revisions.get(key) ?? 0);
                this.revisions.set(key, saved.revision);
                return { type: "saveResult", id, ok: true };
            }
            const revision = this.revisions.get(key);
            if (revision === undefined) return { type: "saveResult", id, ok: true, value: false };
            await this.api.remove(key, revision);
            this.revisions.delete(key);
            return { type: "saveResult", id, ok: true, value: true };
        } catch (error) {
            const code = codeOf(error);
            if (code === "STATE_NOT_FOUND") {
                this.revisions.delete(key);
                return { type: "saveResult", id, ok: true, value: request.type === "load" ? null : false };
            }
            return { type: "saveResult", id, ok: false, code };
        }
    }
}
