import { EMAIL_PRIORITIES, EMAIL_TYPE_PRIORITY, type EmailPriority, type EmailType } from "@andy-code-cat/contracts";

/**
 * Priority of outgoing e-mail under the daily cap (PROJECT_HUB_SPEC.md §6.1). The map of every kind
 * lives in packages/contracts (EMAIL_TYPE_PRIORITY), next to the list of kinds, so a kind cannot
 * exist without a priority.
 */
export type { EmailPriority };

/** Sort key stored on each outbox item: 0 = critical goes first. */
export const EMAIL_PRIORITY_RANK: Record<EmailPriority, number> = { critical: 0, transactional: 1, bulk: 2 };

export function emailPriorityOf(type: EmailType): EmailPriority {
    const priority = EMAIL_TYPE_PRIORITY[type];
    // A stored item of a kind removed since it was queued: never guess, refuse loudly.
    if (!priority) throw new Error(`E-mail kind without priority: ${type}`);
    return priority;
}

export function emailPriorityRankOf(type: EmailType): number {
    return EMAIL_PRIORITY_RANK[emailPriorityOf(type)];
}

export function emailPriorityOfRank(rank: number): EmailPriority | undefined {
    return EMAIL_PRIORITIES.find((priority) => EMAIL_PRIORITY_RANK[priority] === rank);
}
