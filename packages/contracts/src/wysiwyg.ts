import { z } from "zod";

// ── Input schemas ─────────────────────────────────────────────────────────────

/** The session starts from the origin version's stored source, read by the server; never from the client. */
export const createWysiwygEditSessionSchema = z.object({
    conversationId: z.string().min(1).max(100),
    originSnapshotId: z.string().min(1).max(100),
});

/**
 * Where an edited element is, in the version's SOURCE: the nearest element carrying a stable
 * `data-pf-id` given by the platform (the element itself, or an ancestor; null = <body>), then the
 * element-child indices from there. `tag` and the edit's `before` text are checked on the source
 * before anything is written, so an element the preview's scripts moved or created is refused,
 * never guessed.
 */
export const wysiwygEditLocatorSchema = z.object({
    anchor: z.string().min(1).max(80).nullable(),
    path: z.array(z.number().int().min(0).max(10000)).max(30),
    tag: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
});

/**
 * One visual edit, as an operation on the source (WYSIWYG_EDIT_MODE_SPEC.md §"Edits are
 * operations"). The editor never sends a document: the preview it shows has been through the
 * platform runtime and the site's own scripts, and a serialised copy of it is not a source
 * (production, 2026-12-07: a save stored the inlined CSS, the compiled form and the page state).
 */
export const wysiwygEditOpSchema = z.object({
    kind: z.literal("text"),
    target: wysiwygEditLocatorSchema,
    /** The element's text in the origin version, whitespace collapsed: the check before writing. */
    before: z.string().max(20000),
    /** The element's new inner HTML (inline formatting allowed; scripts and handlers are removed). */
    html: z.string().max(50000),
});

export const saveWysiwygEditStateSchema = z.object({
    /** Every edit of the session so far, one per element (the last one wins). */
    ops: z.array(wysiwygEditOpSchema).max(500),
});

export const commitWysiwygSessionSchema = z.object({
    /** Optional human-readable description stored in snapshot metadata. */
    description: z.string().max(300).optional(),
    /**
     * AL-040 — the contentHash of the origin version this session was opened on, as the
     * client received it. Declared at commit rather than at session open so the check happens
     * at the moment of the write, which is when the base can actually have moved.
     */
    baseContentHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

// ── Types ─────────────────────────────────────────────────────────────────────

export type CreateWysiwygEditSessionInput = z.infer<typeof createWysiwygEditSessionSchema>;
export type SaveWysiwygEditStateInput = z.infer<typeof saveWysiwygEditStateSchema>;
export type CommitWysiwygSessionInput = z.infer<typeof commitWysiwygSessionSchema>;
export type WysiwygEditLocator = z.infer<typeof wysiwygEditLocatorSchema>;
export type WysiwygEditOp = z.infer<typeof wysiwygEditOpSchema>;

/** An operation the server could not apply to the source, and why (shown to the user). */
export interface WysiwygRejectedOp {
    target: WysiwygEditLocator;
    reason: "anchor_missing" | "anchor_ambiguous" | "path_missing" | "tag_mismatch" | "text_changed" | "platform_owned";
}

export interface WysiwygEditSessionDto {
    id: string;
    projectId: string;
    userId: string;
    conversationId: string;
    originSnapshotId: string;
    currentHtml: string;
    currentCss: string;
    currentJs: string;
    committedSnapshotId?: string;
    /** The session's edits, applied to the origin's source to give `currentHtml`. */
    ops?: WysiwygEditOp[];
    /** Edits of the last save that could not be applied to the source. */
    rejectedOps?: WysiwygRejectedOp[];
    operationCount: number;
    /** "ops-v1": built on the server from the origin's source plus edit operations. Older sessions have none. */
    engine?: "ops-v1";
    status: "active" | "committed";
    createdAt: string;
    updatedAt: string;
}
