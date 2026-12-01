import type { SystemNotification } from "../entities/SystemNotification";

export type CreateSystemNotificationInput = Omit<SystemNotification, "id" | "createdAt" | "status" | "readAt">;

export interface SystemNotificationQuery {
    domain?: SystemNotification["domain"];
    severity?: SystemNotification["severity"];
    status?: SystemNotification["status"];
    projectId?: string;
    limit?: number;
}

/** Identifies the unread notification that new events of the same kind are added to. */
export interface SystemNotificationCoalesceKey {
    userId: string;
    projectId: string;
    sourceEventType: SystemNotification["sourceEventType"];
    /** Narrows the kind, e.g. the form id. */
    key: string;
}

export interface SystemNotificationRepository {
    create(input: CreateSystemNotificationInput): Promise<SystemNotification>;
    listForUser(userId: string, query?: SystemNotificationQuery): Promise<SystemNotification[]>;
    listForAdmin(query?: SystemNotificationQuery): Promise<SystemNotification[]>;
    markRead(id: string, userId: string): Promise<SystemNotification | null>;
    /**
     * Adds one event to the user's unread notification with the same key created since `since`, or
     * creates it. `metadata.count` holds the number of events; `text` words the notification for
     * that count; the notification moves to the top (createdAt = now).
     */
    coalesce(
        key: SystemNotificationCoalesceKey,
        since: Date,
        input: CreateSystemNotificationInput,
        text: (count: number) => { title: string; message: string },
    ): Promise<SystemNotification>;

    /** Remove every notification addressed to an account (account deletion). */
    deleteByUser(userId: string): Promise<number>;
}
