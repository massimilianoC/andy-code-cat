/**
 * A chat follow-up is evolved from the saved version the server reads whole
 * (FOCUSED_EDIT_SPEC.md "Whole-version context"), not from what the code editor holds. Unsaved
 * editor changes would therefore be left out of the turn without a word (Rule Zero): the send is
 * held and the user chooses — save them as a version and send on it, or send on the saved version.
 */

export type EditorArtifacts = { html: string; css: string; js: string };

export type UnsavedEditorChoice = "save-and-send" | "send-without" | "cancel";

/**
 * True when the turn would leave editor changes out: a non-focused turn on a saved version while
 * the editor differs from that version. A focused edit carries the editor content in the request,
 * a turn without a saved version sends the editor content as its base, and an empty editor (not
 * loaded) holds nothing to lose.
 */
export function hasUnsavedEditorChanges(input: {
    editor: EditorArtifacts;
    base: { html?: string; css?: string; js?: string } | null | undefined;
    focused: boolean;
}): boolean {
    const { editor, base } = input;
    if (input.focused || !base) return false;
    if (!editor.html && !editor.css && !editor.js) return false;
    return (["html", "css", "js"] as const).some((file) => editor[file] !== (base[file] ?? ""));
}

/** What each choice does. Saving comes first; the turn is then sent on the version just saved. */
export function planForUnsavedChoice(choice: UnsavedEditorChoice): { save: boolean; send: boolean } {
    switch (choice) {
        case "save-and-send": return { save: true, send: true };
        case "send-without": return { save: false, send: true };
        case "cancel": return { save: false, send: false };
    }
}
