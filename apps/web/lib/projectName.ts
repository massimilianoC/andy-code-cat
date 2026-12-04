/** Same bounds as the API (projectRoutes createProjectSchema: trimmed, 3–80 characters). */
export const PROJECT_NAME_MIN_CHARS = 3;
export const PROJECT_NAME_MAX_CHARS = 80;

/**
 * A project name taken from what the person wrote (the Vibe description): the first 64
 * characters, whitespace collapsed; when that is too short for a name, the fallback.
 */
export function projectNameFrom(text: string, fallback: string): string {
    const name = text.replace(/\s+/g, " ").trim().slice(0, 64).trim();
    return name.length >= PROJECT_NAME_MIN_CHARS ? name : fallback;
}

export function isValidProjectName(name: string): boolean {
    const trimmed = name.trim();
    return trimmed.length >= PROJECT_NAME_MIN_CHARS && trimmed.length <= PROJECT_NAME_MAX_CHARS;
}
