import { describe, expect, it } from "vitest";
import { SCORE_ENTRY_INPUT_GUARD_MS, inputGuardPassed, scoreEntryCommand } from "../scoreEntry";

describe("score entry input", () => {
    const opened = 10_000;
    const later = opened + SCORE_ENTRY_INPUT_GUARD_MS;

    it("saves only with START, never with A (the button games use to play)", () => {
        expect(scoreEntryCommand("start", opened, later)).toBe("save");
        expect(scoreEntryCommand("a", opened, later)).toBe("next");
        expect(scoreEntryCommand("b", opened, later)).toBe("previous");
        expect(scoreEntryCommand("select", opened, later)).toBe("skip");
        expect(scoreEntryCommand("x", opened, later)).toBeNull();
    });

    it("ignores every input right after the screen opens", () => {
        for (const action of ["start", "a", "b", "select", "up"] as const) {
            expect(scoreEntryCommand(action, opened, opened + SCORE_ENTRY_INPUT_GUARD_MS - 1)).toBeNull();
        }
        expect(inputGuardPassed(opened, opened + 100)).toBe(false);
        expect(inputGuardPassed(opened, later)).toBe(true);
    });
});
