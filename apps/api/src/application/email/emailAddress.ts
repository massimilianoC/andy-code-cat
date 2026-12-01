import { createHash } from "crypto";

/** "massimo@example.com" → "ma***@example.com": enough to recognise it in a log, not to use it. */
export function maskEmail(address: string): string {
    const [local = "", domain = ""] = address.trim().split("@");
    const shown = local.slice(0, Math.min(2, Math.max(1, local.length - 1)));
    return `${shown}***@${domain}`;
}

/** Hash of the lower-cased address: lets the superadmin find one recipient's e-mails exactly. */
export function hashEmail(address: string): string {
    return createHash("sha256").update(address.trim().toLowerCase(), "utf8").digest("hex");
}

/** A plain address only (no display name, no list): what may go into To or Reply-To. */
export function isPlainEmail(value: unknown): value is string {
    return typeof value === "string" && value.length <= 254 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(value);
}
