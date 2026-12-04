/** €0, €0.0042, €1.24, €18 — same rounding as the usage dashboard. */
export function formatEur(value: number): string {
    if (value <= 0) return "€0";
    if (value < 0.01) return `€${value.toFixed(4)}`;
    if (value < 10) return `€${value.toFixed(2)}`;
    return `€${value.toFixed(0)}`;
}

/** "adesso", "5 min fa", … through the app's i18n time keys; dates older than a week as "3 dic". */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function relativeTime(dateString: string, t: (key: string, opts?: any) => string, now = Date.now()): string {
    const diff = now - new Date(dateString).getTime();
    const minutes = Math.floor(diff / 60_000);
    if (minutes < 2) return t("time.justNow");
    if (minutes < 60) return t("time.minutesAgo", { count: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t("time.hoursAgo", { count: hours });
    const days = Math.floor(hours / 24);
    if (days < 7) return t("time.daysAgo", { count: days });
    return new Date(dateString).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
