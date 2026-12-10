/**
 * Lenient on/off parsing for environment flags whose wrong spelling must not stop the process
 * from booting. Used for the spend kill switch (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4): an
 * operator who writes `TRUE`, `1` or `yes` in an emergency means "on".
 */
const ON = new Set(["true", "1", "yes", "on"]);

export function isFlagOn(raw: string | undefined): boolean {
    return raw !== undefined && ON.has(raw.trim().toLowerCase());
}
