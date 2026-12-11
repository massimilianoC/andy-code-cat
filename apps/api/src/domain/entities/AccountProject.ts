/**
 * The account's project (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §1, §3, phase AH1): a project
 * of kind `account`, one per user, created lazily the first time its Hub is opened. It is the
 * account's place in the project tree; it has no artifact (no versions, no publication, no
 * workspace) and, until the inheritance walk (AH2), no data any prompt reads.
 */
export interface AccountProject {
    id: string;
    ownerUserId: string;
    name: string;
    createdAt: Date;
}
