import type { EmailMessage } from "../../domain/email/Email";
import { isPlainEmail } from "./emailAddress";

export interface FormOwnerEmailInput {
    ownerEmail: string;
    projectName: string;
    formTitle: string;
    /** Declared fields in form order, with what the visitor sent. */
    values: Array<{ label: string; type: string; value: string | number | boolean | undefined }>;
    /** Absolute link to PROGETTO → Dati → Moduli. */
    workspaceUrl: string;
}

const MAX_VALUE_CHARS = 2_000;

function line(text: string): string {
    return text.replace(/[\r\n]+/g, " ").trim();
}

/**
 * The e-mail a project owner receives for each form submission: sober plain text (deliverability
 * without a signed domain), the submitted values in form order, Reply-To = the visitor's
 * e-mail field when the form has one, so "Reply" answers the visitor.
 */
export function buildFormOwnerEmail(input: FormOwnerEmailInput): EmailMessage {
    const rows = input.values
        .filter((entry) => entry.type !== "hidden_context")
        .map((entry) => {
            const raw = entry.value === undefined || entry.value === "" ? "—" : String(entry.value);
            const value = raw.length > MAX_VALUE_CHARS ? `${raw.slice(0, MAX_VALUE_CHARS)}…` : raw;
            return value.includes("\n") ? `${line(entry.label)}:\n${value}` : `${line(entry.label)}: ${value}`;
        });
    const replyTo = input.values.find((entry) => entry.type === "email" && isPlainEmail(entry.value))?.value as string | undefined;

    const text = [
        `Hai ricevuto un nuovo invio dal modulo «${line(input.formTitle)}» del progetto «${line(input.projectName)}».`,
        "",
        ...rows,
        "",
        "Trovi tutti gli invii in Andy, PROGETTO → Dati → Moduli:",
        input.workspaceUrl,
        "",
        "—",
        replyTo
            ? "Messaggio automatico. Con «Rispondi» scrivi all'indirizzo che il visitatore ha indicato nel modulo."
            : "Messaggio automatico: non rispondere a questo indirizzo.",
        "Puoi disattivare queste e-mail dal progetto: PROGETTO → Info → Notifiche dei moduli.",
    ].join("\n");

    return {
        to: input.ownerEmail,
        subject: line(`Nuovo invio: ${input.formTitle} — ${input.projectName}`).slice(0, 180),
        text,
        ...(replyTo ? { replyTo } : {}),
    };
}
