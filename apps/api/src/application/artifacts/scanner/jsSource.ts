/**
 * A lexical view of generated JavaScript for the scanner: comments removed, string and template
 * contents blanked (so an identifier inside a string is never read as code), the literals kept
 * apart (so selectors and ids inside strings can be checked). Not a parser: it only has to tell
 * code, strings, regex literals and comments apart, which is what every rule of the scanner
 * needs. Syntax validity is the job of `generatedJavaScriptSyntax` (rule JS_SYNTAX).
 */
export interface JsSourceView {
    /** The source with comments removed and string/template/regex contents replaced by spaces; quotes kept. */
    code: string;
    /** The source with comments removed and literals kept as written (for call shapes like addEventListener('submit'). */
    stripped: string;
    /** Contents of every string and template literal (template expressions included as text). */
    strings: string[];
    commentBytes: number;
}

const REGEX_PRECEDERS = new Set(["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);
const REGEX_KEYWORDS = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "instanceof", "yield", "await"]);

export function viewJsSource(source: string): JsSourceView {
    const out: string[] = [];
    const kept: string[] = [];
    const strings: string[] = [];
    let commentBytes = 0;
    let i = 0;
    const n = source.length;
    // The last significant code character and word, for the regex-or-division decision.
    let lastChar = "";
    let lastWord = "";

    const blank = (text: string) => text.replace(/[^\n]/g, " ");

    while (i < n) {
        const c = source[i]!;
        const next = source[i + 1];
        if (c === "/" && next === "/") {
            const end = source.indexOf("\n", i);
            const stop = end === -1 ? n : end;
            commentBytes += stop - i;
            i = stop;
            continue;
        }
        if (c === "/" && next === "*") {
            const end = source.indexOf("*/", i + 2);
            const stop = end === -1 ? n : end + 2;
            commentBytes += stop - i;
            out.push(blank(source.slice(i, stop)).replace(/ +/g, " "));
            kept.push(" ");
            i = stop;
            continue;
        }
        if (c === "\"" || c === "'" || c === "`") {
            let j = i + 1;
            let depth = 0;
            while (j < n) {
                const d = source[j]!;
                if (d === "\\") { j += 2; continue; }
                if (c === "`") {
                    if (d === "$" && source[j + 1] === "{") { depth++; j += 2; continue; }
                    if (d === "}" && depth > 0) { depth--; j++; continue; }
                    if (d === "`" && depth === 0) break;
                } else if (d === c || d === "\n") {
                    break;
                }
                j++;
            }
            const content = source.slice(i + 1, Math.min(j, n));
            strings.push(content);
            out.push(c, blank(content), j < n && source[j] !== "\n" ? c : "");
            kept.push(source.slice(i, j < n && source[j] !== "\n" ? j + 1 : j));
            i = j < n && source[j] !== "\n" ? j + 1 : j;
            lastChar = c;
            lastWord = "";
            continue;
        }
        if (c === "/" && (lastChar === "" || REGEX_PRECEDERS.has(lastChar) || REGEX_KEYWORDS.has(lastWord))) {
            let j = i + 1;
            let inClass = false;
            while (j < n && source[j] !== "\n") {
                const d = source[j]!;
                if (d === "\\") { j += 2; continue; }
                if (d === "[") inClass = true;
                else if (d === "]") inClass = false;
                else if (d === "/" && !inClass) break;
                j++;
            }
            if (j < n && source[j] === "/") {
                j++;
                while (j < n && /[a-z]/i.test(source[j]!)) j++;
                out.push("/", blank(source.slice(i + 1, j - 1)), "/");
                kept.push(source.slice(i, j));
                i = j;
                lastChar = "/";
                lastWord = "";
                continue;
            }
        }
        out.push(c);
        kept.push(c);
        if (/[A-Za-z0-9_$]/.test(c)) {
            lastWord = /[A-Za-z0-9_$]/.test(lastChar) ? lastWord + c : c;
            lastChar = c;
        } else if (!/\s/.test(c)) {
            lastChar = c;
            lastWord = "";
        }
        i++;
    }
    return { code: out.join(""), stripped: kept.join(""), strings, commentBytes };
}

/** Occurrences of `pattern` (global) in `text`. */
export function countMatches(text: string, pattern: RegExp): number {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
    return [...text.matchAll(new RegExp(pattern.source, flags))].length;
}
