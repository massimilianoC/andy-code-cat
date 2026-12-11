export type SystemNotificationAudience = "user" | "superadmin" | "both";
export type SystemNotificationDomain = "media" | "llm" | "publish" | "export" | "system" | "data";
export type SystemNotificationSeverity = "info" | "warning" | "error";
export type SystemNotificationStatus = "unread" | "read";

export type SystemNotificationSourceEventType =
    | "media_provider_failed"
    | "forms_default_unavailable"
    | "form_manifest_invalid"
    | "media_provider_fallback_used"
    | "media_resolution_failed"
    | "media_persistence_failed"
    | "publish_blocked_unresolved_media"
    | "export_blocked_unresolved_media"
    | "pipeline_run_blocked"
    | "background_run_done"
    | "background_run_failed"
    | "form_submission_received"
    /** A kiosk turned guests away for a cap or for credit (C2, KioskGuestRefusalNotifier): once per kiosk and reason per hour. */
    | "kiosk_guest_refused";

export interface SystemNotification {
    id: string;
    projectId?: string;
    userId?: string;
    audience: SystemNotificationAudience;
    domain: SystemNotificationDomain;
    severity: SystemNotificationSeverity;
    status: SystemNotificationStatus;
    title: string;
    message: string;
    sourceEventType: SystemNotificationSourceEventType;
    metadata: Record<string, unknown>;
    createdAt: Date;
    readAt?: Date;
}
