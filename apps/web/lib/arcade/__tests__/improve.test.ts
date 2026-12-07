import { describe, expect, it } from "vitest";
import { addSuggestion, buildImproveMessage, canSendImprovement, IMPROVE_MAX_ERRORS } from "../improve";

const labels = {
    heading: "🎮 Segnalazione dall'Arcade:",
    measured: "Rilevato durante la partita:",
    hung: "il gioco si è bloccato",
    line: (line: number) => `riga ${line}`,
};

describe("buildImproveMessage", () => {
    it("is the player's report under a heading", () => {
        expect(buildImproveMessage({ report: "  il salto è troppo corto ", issues: [], hung: false, labels }))
            .toBe("🎮 Segnalazione dall'Arcade:\nil salto è troppo corto");
    });

    it("adds what the Arcade measured: the freeze first, then at most five errors, one line each", () => {
        const issues = Array.from({ length: 7 }, (_, i) => ({ kind: "script" as const, message: `TypeError\n  at x${i}`, line: i + 1 }));
        const message = buildImproveMessage({ report: "troppo difficile", issues, hung: true, labels });
        const measured = message.split("\n\n")[1]!.split("\n");
        expect(measured[0]).toBe("Rilevato durante la partita:");
        expect(measured[1]).toBe("- il gioco si è bloccato");
        expect(measured[2]).toBe("- TypeError at x0 (riga 1)");
        expect(measured).toHaveLength(2 + IMPROVE_MAX_ERRORS);
    });
});

describe("addSuggestion", () => {
    it("adds a quick report on its own line, once", () => {
        const once = addSuggestion("il salto è corto", "È troppo difficile");
        expect(once).toBe("il salto è corto\nÈ troppo difficile\n");
        expect(addSuggestion(once, "È troppo difficile")).toBe(once);
        expect(addSuggestion("", "C'è un bug")).toBe("C'è un bug\n");
        // typing after a quick report goes on the next line
        expect(`${addSuggestion("", "C'è un bug")}il nemico non muore`).toBe("C'è un bug\nil nemico non muore");
    });
});

describe("canSendImprovement", () => {
    it("needs a few words, or an error or a freeze the Arcade measured", () => {
        expect(canSendImprovement(" ok", [], false)).toBe(false);
        expect(canSendImprovement("più nemici", [], false)).toBe(true);
        expect(canSendImprovement("", [{ kind: "blocked", message: "eval" }], false)).toBe(true);
        expect(canSendImprovement("", [], true)).toBe(true);
    });
});
