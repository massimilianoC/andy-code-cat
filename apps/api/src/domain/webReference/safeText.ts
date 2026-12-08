/**
 * Allow-lists for the free-text values a web page can put into a style reference
 * (docs/specs/WEB_REFERENCE_MODULE.md §3, prompt injection).
 *
 * A page controls its font names, CSS variable values, `lang`, titles and alt texts. Anything that can
 * reach the model's context must look like what it claims to be (a font name, a CSS length, a language
 * tag), or it is replaced or dropped. This narrows, it does not abolish: a four-word "font name" made of
 * plain words still passes, which is why the context block also frames everything as data.
 */

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

/** Any page string: control and bidi-override characters removed, length capped. */
export function capText(value: unknown, maxChars: number): string {
    if (typeof value !== "string") return "";
    return value.replace(CONTROL_CHARS, "").slice(0, maxChars);
}

/** Words that belong to an instruction to a model, not to a typeface name. */
const PROMPT_WORDS = /\b(ignore|disregard|instructions?|prompt|system|assistant|previous|override|jailbreak|reveal|pretend|respond|output)\b/i;

/**
 * A font family name: letters, digits, spaces and hyphens, at most 40 chars and 4 words, and none of the
 * words of an instruction to a model; otherwise "custom".
 */
export function safeFontFamily(name: string): string {
    const bare = name.trim().replace(/^["']|["']$/g, "").trim();
    const ok = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,39}$/u.test(bare) && bare.split(/\s+/).length <= 4
        && (GENERIC_FAMILIES.test(bare) || !PROMPT_WORDS.test(bare)); // "system-ui" is a generic family
    return ok ? bare : "custom";
}

/** A font stack, each family through safeFontFamily (at most 8 families). */
export function safeFontStack(stack: unknown): string {
    if (typeof stack !== "string") return "custom";
    return stack.split(",").slice(0, 8).map(safeFontFamily).join(", ");
}

const GENERIC_FAMILIES = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|emoji|math)$/i;

/** A BCP-47-like language tag ("it", "en-GB", "zh-Hant-TW"), otherwise "". */
export function safeLang(value: unknown): string {
    const text = typeof value === "string" ? value.trim() : "";
    return /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,3}$/i.test(text) ? text : "";
}

export function safeHex(value: unknown): string | null {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

/** A CSS custom property name. */
export function safeCssVariableName(value: unknown): string | null {
    return typeof value === "string" && /^--[A-Za-z0-9_-]{1,60}$/.test(value) ? value : null;
}

const CSS_HEX = /^#[0-9a-f]{3,8}$/i;
/** rgb(…), oklch(…), color(display-p3 …): arguments are numbers, hex colours or colour-space names only. */
function isColorFunction(token: string): boolean {
    const match = /^(rgba?|hsla?|oklch|oklab|lab|lch|color|light-dark)\(([^()]{1,80})\)$/i.exec(token);
    if (!match) return false;
    const args = match[2]!.split(/[\s,/]+/).filter(Boolean);
    return args.length > 0 && args.every((arg) =>
        /^[+-]?(\d+\.?\d*|\.\d+)(%|deg|turn|rad)?$/i.test(arg)
        || CSS_HEX.test(arg)
        || /^(none|srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|xyz-d50|xyz-d65)$/i.test(arg));
}
const CSS_NUMBER = /^-?(\d+\.?\d*|\.\d+)(px|rem|em|%|vh|vw|vmin|vmax|ch|ex|pt|s|ms|deg|fr)?$/i;
const CSS_KEYWORD = /^(none|auto|inherit|initial|unset|normal|bold|bolder|lighter|transparent|currentcolor|inset|solid|dashed|dotted)$/i;

/**
 * A CSS value made only of colours, numbers/lengths and a few keywords (e.g. "#2563eb", "12px",
 * "0 4px 12px rgba(0,0,0,.1)"). A font stack is accepted only for a font-related variable, when it has
 * a generic family or more than one family, all of them valid names. Anything else: null (dropped).
 */
export function safeCssValue(value: unknown, options: { fontStackAllowed?: boolean; maxChars?: number } = {}): string | null {
    if (typeof value !== "string") return null;
    const text = value.trim();
    const maxChars = options.maxChars ?? 80;
    if (text.length === 0 || text.length > maxChars) return null;

    const tokens = text.match(/[a-z-]+\([^()]*\)|[^\s,]+|,/gi) ?? [];
    if (tokens.length > 0 && tokens.length <= 16
        && tokens.every((t) => t === "," || CSS_HEX.test(t) || isColorFunction(t) || CSS_NUMBER.test(t) || CSS_KEYWORD.test(t))) {
        return text;
    }

    if (options.fontStackAllowed) {
        const families = text.split(",").map((f) => f.trim()).filter(Boolean);
        const valid = families.length > 0 && families.length <= 6 && families.every((f) => safeFontFamily(f) !== "custom");
        const looksLikeStack = families.length > 1 || families.some((f) => GENERIC_FAMILIES.test(f.replace(/^["']|["']$/g, "")));
        if (valid && looksLikeStack) return families.map(safeFontFamily).join(", ");
    }
    return null;
}

/** An absolute http(s) URL, or the "data:…" placeholder; otherwise null. */
export function safeResourceUrl(value: unknown, maxChars = 500): string | null {
    if (typeof value !== "string") return null;
    if (value === "data:…") return value;
    if (!/^https?:\/\/[^\s<>"'`]+$/i.test(value)) return null;
    return value.slice(0, maxChars);
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
    return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}
