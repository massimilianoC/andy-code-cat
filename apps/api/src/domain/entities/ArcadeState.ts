/**
 * One saved value of one player for one game (PROJECT_DATA_STORE.md §4.3, phase D2).
 *
 * The subject is resolved by the server — `user:<platform user id>` from the JWT — and never read
 * from a request. The value is stored as its JSON text: no field of a game's data ever becomes a
 * MongoDB field name or operator.
 */
export interface ArcadeStateScope {
    ownerUserId: string;
    projectId: string;
    subjectKey: string;
}

/** The project's saves across every player (owner's data panel, deletion). */
export interface ArcadeStateProjectScope {
    ownerUserId: string;
    projectId: string;
}

export interface ArcadeStateEntry {
    id: string;
    ownerUserId: string;
    projectId: string;
    subjectKey: string;
    key: string;
    valueJson: string;
    revision: number;
    sizeBytes: number;
    updatedAt: Date;
}

export function arcadeSubjectOfUser(userId: string): string {
    return `user:${userId}`;
}
