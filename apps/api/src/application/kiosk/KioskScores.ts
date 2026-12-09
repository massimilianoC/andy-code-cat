/**
 * Guest scores of a kiosk item (docs/specs/KIOSK_MODE.md §5.4, §10.4): the item's leaderboard,
 * scoped to the kiosk's owner through ManageLeaderboard — the same boards the owner's Arcade shows.
 * Only an item a guest may see and whose published version declares a leaderboard has scores, and
 * only while the kiosk's `leaderboards` function is on.
 *
 * The HTTP route in front of this carries the anonymous-write protections (rate limits, Origin,
 * body cap, honeypot); this class decides what the request may touch.
 */
import type { LeaderboardEntryDto, LeaderboardSubmitResultDto } from "@andy-code-cat/contracts";
import type { ManageLeaderboard } from "../leaderboard/ManageLeaderboard";
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { ReadPublicKiosk } from "./ReadPublicKiosk";
import { hashSubmitterIp } from "../forms/SubmitPublishedForm";

export type KioskScoreRefusal = "KIOSK_NOT_FOUND" | "KIOSK_SCORES_UNAVAILABLE" | "KIOSK_LEADERBOARDS_OFF";

export interface KioskScoresDependencies {
    read: Pick<ReadPublicKiosk, "kiosk" | "item">;
    leaderboard: Pick<ManageLeaderboard, "top" | "submit">;
    ipHashSalt: string;
}

export const KIOSK_SCORE_TOP = 10;

export class KioskScores {
    constructor(private readonly deps: KioskScoresDependencies) { }

    private async board(slug: string, projectId: string): Promise<{ kiosk: Kiosk } | { refused: KioskScoreRefusal }> {
        const kiosk = await this.deps.read.kiosk(slug);
        if (!kiosk) return { refused: "KIOSK_NOT_FOUND" };
        // The kiosk's leaderboards function (§12.1.7), on the server: off, no score is read or taken.
        if (!kiosk.settings.functions.includes("leaderboards")) return { refused: "KIOSK_LEADERBOARDS_OFF" };
        const item = await this.deps.read.item(kiosk, projectId);
        if (!item || !item.leaderboard) return { refused: "KIOSK_SCORES_UNAVAILABLE" };
        return { kiosk };
    }

    async top(slug: string, projectId: string, boardId: string, limit: number): Promise<{ entries: LeaderboardEntryDto[] } | { refused: KioskScoreRefusal }> {
        const found = await this.board(slug, projectId);
        if ("refused" in found) return found;
        return { entries: await this.deps.leaderboard.top({ ownerUserId: found.kiosk.ownerUserId, projectId, boardId }, limit) };
    }

    async submit(slug: string, projectId: string, input: { boardId: string; player: string; score: number }, ip: string): Promise<LeaderboardSubmitResultDto | { refused: KioskScoreRefusal }> {
        const found = await this.board(slug, projectId);
        if ("refused" in found) return found;
        return this.deps.leaderboard.submit(
            { ownerUserId: found.kiosk.ownerUserId, projectId, boardId: input.boardId },
            { player: input.player, score: input.score },
            KIOSK_SCORE_TOP,
            { kioskId: found.kiosk.id, ipHash: hashSubmitterIp(this.deps.ipHashSalt, ip) },
        );
    }
}
