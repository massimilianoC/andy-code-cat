import { ApiError } from "@/lib/api/call";

/** Refusals the owner's kiosk screens explain in their own words; others show the server's message. */
const KNOWN = new Set([
    "KIOSK_SLUG_TAKEN", "KIOSK_LIMIT_REACHED", "KIOSK_ITEM_INVALID", "KIOSK_DEFAULT_UNDELETABLE", "KIOSK_PENDING_NOT_FOUND", "KIOSK_SHELF_FULL",
    "KIOSK_SHELF_CHANGED", "KIOSK_APPROVAL_PUBLISH_FAILED",
    "GUIDE_NOT_FOUND", "GUIDE_NESTED", "GUIDE_INVALID", "VALIDATION_ERROR",
]);

export function kioskErrorText(error: unknown, t: (key: string) => string): string {
    if (error instanceof ApiError && error.code && KNOWN.has(error.code)) return t(`kioskHub.errors.${error.code}`);
    if (error instanceof ApiError && error.status === 400) return t("kioskHub.errors.VALIDATION_ERROR");
    if (error instanceof ApiError && error.userMessage) return error.userMessage;
    return error instanceof Error && error.message ? error.message : t("kioskHub.errors.generic");
}
