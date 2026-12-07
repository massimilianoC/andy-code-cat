/**
 * "Migliora questo gioco" (ARCADE_LIBRARY_REVIEW.md §9): the player's report becomes a message in
 * the game's chat, answered by the same background workspace turn as a message written in the
 * workspace (lib/workspace/workspaceTurnRequest.ts). This file only writes the message: the report
 * in the player's words, plus what the Arcade measured during the game (script errors, a freeze),
 * so Andy also fixes what the player did not see.
 */

export const IMPROVE_REPORT_MAX_CHARS = 1500;
export const IMPROVE_MAX_ERRORS = 5;

export interface ArcadeGameIssue {
    kind: "script" | "blocked";
    message: string;
    line?: number;
}

/** Quick reports the player can add with one tap; the text is in the player's language. */
export const IMPROVE_SUGGESTIONS = ["tooHard", "tooEasy", "controls", "moreLevels", "graphics", "bug"] as const;
export type ImproveSuggestion = (typeof IMPROVE_SUGGESTIONS)[number];

/** Adds a quick report to the text, once, on its own line; what is typed next starts a new line. */
export function addSuggestion(text: string, suggestion: string): string {
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    if (lines.includes(suggestion)) return text;
    return `${[...lines, suggestion].join("\n")}\n`.slice(0, IMPROVE_REPORT_MAX_CHARS);
}

export function buildImproveMessage(input: {
    report: string;
    issues: readonly ArcadeGameIssue[];
    hung: boolean;
    labels: { heading: string; measured: string; hung: string; line: (line: number) => string };
}): string {
    const report = input.report.trim().slice(0, IMPROVE_REPORT_MAX_CHARS);
    const measured = [
        ...(input.hung ? [input.labels.hung] : []),
        ...input.issues.slice(0, IMPROVE_MAX_ERRORS).map((issue) =>
            `${issue.message.replace(/\s+/g, " ").trim().slice(0, 300)}${issue.line ? ` (${input.labels.line(issue.line)})` : ""}`),
    ];
    const parts = [`${input.labels.heading}\n${report}`];
    if (measured.length) parts.push(`${input.labels.measured}\n${measured.map((line) => `- ${line}`).join("\n")}`);
    return parts.join("\n\n");
}

/** Something to send: words from the player, or at least an error the Arcade measured. */
export function canSendImprovement(report: string, issues: readonly ArcadeGameIssue[], hung: boolean): boolean {
    return report.trim().length >= 3 || issues.length > 0 || hung;
}
