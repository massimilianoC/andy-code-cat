/**
 * Lenient on/off parsing for environment flags whose wrong spelling must not stop the process
 * from booting. Used for the spend kill switch (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4): an
 * operator who writes `TRUE`, `1` or `yes` in an emergency means "on".
 */
const ON = new Set(["true", "1", "yes", "on"]);
const OFF = new Set(["false", "0", "no", "off"]);

export function isFlagOn(raw: string | undefined): boolean {
    return raw !== undefined && ON.has(raw.trim().toLowerCase());
}

/**
 * A non-empty value that is neither on nor off: read as off, so a misspelt switch would be silently
 * off. The boot line warns about it (`flagWarning`).
 */
export function isUnrecognisedFlag(raw: string | undefined): boolean {
    const value = raw?.trim().toLowerCase() ?? "";
    return value !== "" && !ON.has(value) && !OFF.has(value);
}

/** The boot warning for a flag value that is neither on nor off; null when the value is understood. */
export function flagWarning(name: string, raw: string | undefined): string | null {
    if (!isUnrecognisedFlag(raw)) return null;
    return `${name}=${JSON.stringify(raw)} is not a recognised value (true/1/yes/on or false/0/no/off): it is read as OFF.`;
}
