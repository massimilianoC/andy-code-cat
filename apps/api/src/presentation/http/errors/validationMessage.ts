import type { ZodIssue } from "zod";

/**
 * Turns request-validation issues into one plain Italian sentence that names the field and the
 * rule, so the person knows what to fix (owner, 2026-12-04: "Alcuni campi della richiesta non
 * sono validi" alone said nothing). The full issues still travel in `details` for the client.
 */
const FIELD_LABELS: Record<string, { label: string; feminine?: boolean }> = {
    prompt: { label: "la descrizione", feminine: true },
    name: { label: "il nome" },
    email: { label: "l'email", feminine: true },
    password: { label: "la password", feminine: true },
    slug: { label: "l'indirizzo" },
    title: { label: "il titolo" },
    description: { label: "la descrizione", feminine: true },
    url: { label: "l'indirizzo web" },
    model: { label: "il modello" },
    provider: { label: "il provider" },
};

function fieldOf(path: ReadonlyArray<string | number>): { label: string; feminine: boolean } {
    const key = path.filter((part): part is string => typeof part === "string").at(-1);
    if (!key) return { label: "un campo", feminine: false };
    const known = FIELD_LABELS[key];
    return known ? { label: known.label, feminine: Boolean(known.feminine) } : { label: `il campo «${path.join(".")}»`, feminine: false };
}

function describeIssue(issue: ZodIssue): string {
    const { label, feminine } = fieldOf(issue.path);
    const capital = label.charAt(0).toUpperCase() + label.slice(1);
    const o = feminine ? "a" : "o";
    switch (issue.code) {
        case "too_small":
            if (issue.type === "string") return Number(issue.minimum) <= 1 ? `${capital} è obbligatori${o}.` : `${capital} deve avere almeno ${issue.minimum} caratteri.`;
            if (issue.type === "array") return `${capital} deve contenere almeno ${issue.minimum} elementi.`;
            return `${capital} deve essere almeno ${issue.minimum}.`;
        case "too_big":
            if (issue.type === "string") return `${capital} può avere al massimo ${issue.maximum} caratteri.`;
            if (issue.type === "array") return `${capital} può contenere al massimo ${issue.maximum} elementi.`;
            return `${capital} può essere al massimo ${issue.maximum}.`;
        case "invalid_type":
            return issue.received === "undefined" ? `Manca ${label}.` : `${capital} ha un formato non valido.`;
        case "invalid_enum_value":
            return `${capital} non è un valore ammesso.`;
        case "invalid_string":
            return `${capital} ha un formato non valido.`;
        default:
            return `${capital} non è valid${o}.`;
    }
}

export function validationUserMessage(issues: ReadonlyArray<ZodIssue>): string {
    if (issues.length === 0) return "Alcuni campi della richiesta non sono validi.";
    const sentences = [...new Set(issues.slice(0, 3).map(describeIssue))];
    const more = issues.length > 3 ? ` (e altri ${issues.length - 3} problemi)` : "";
    return `${sentences.join(" ")}${more}`;
}
