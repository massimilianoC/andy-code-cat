import type { UserStyleProfile } from "../../domain/entities/UserStyleProfile";
import type { ProjectMoodboard } from "../../domain/entities/ProjectMoodboard";
import { STYLE_TAG_CATALOG } from "../../domain/entities/StyleTag";

/** Index for O(1) label lookups by tag id. */
const TAG_LABEL_INDEX = new Map(STYLE_TAG_CATALOG.map((t) => [t.id, t.label]));

export function tagLabels(ids: string[] | undefined): string {
    if (!ids || ids.length === 0) return "";
    return ids.map((id) => TAG_LABEL_INDEX.get(id) ?? id).join(", ");
}

/**
 * Merges user profile + project moodboard into a resolved style context.
 * When moodboard.inheritFromUser is true (or an override array is absent),
 * falls back to the corresponding user profile field.
 */
function resolveField(
    moodboardField: string[] | undefined,
    profileField: string[],
    inheritFromUser: boolean
): string[] {
    if (!inheritFromUser && moodboardField !== undefined) return moodboardField;
    if (!inheritFromUser && moodboardField === undefined) return [];
    // inheritFromUser = true: prefer moodboard override if non-empty, else user profile
    if (moodboardField && moodboardField.length > 0) return moodboardField;
    return profileField;
}

const normalizeText = (value: string): string => value.replace(/\s+/g, " ").trim().toLowerCase();

/** True when every part of a "A — B • Label: C" value already appears in the given text. */
function alreadyStated(value: string, knownText: string): boolean {
    if (!knownText) return false;
    const parts = value.split(/\s+[—•|]\s+/)
        .map((part) => normalizeText(part.replace(/^[A-Za-z ]{2,20}:\s*/, "")))
        .filter(Boolean);
    return parts.length > 0 && parts.every((part) => knownText.includes(part));
}

/** A Guided Mode brief carries its own style and audience sections (buildCanonicalGenerationBrief). */
function isStructuredBrief(brief: string | undefined): boolean {
    return Boolean(brief && /^# PROJECT BRIEF/m.test(brief));
}

/**
 * Builds a human-readable STYLE CONTEXT block to inject into the LLM system prompt.
 * Returns an empty string when no meaningful style data is available.
 *
 * M-8 of the prompt review (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §2.2): each fact is stated once
 * per turn. The project brief stays here, so it persists across turns, except on the turn whose
 * user message IS the brief; audience and style lines that the brief already states are dropped;
 * a structured Guided Mode brief carries its own style section, so the account-level tags are not
 * inherited on top of it (only tags set on the project itself are sent).
 *
 * @param profile  – user style profile (may be null if not yet created)
 * @param moodboard – project moodboard (may be null if not yet created)
 * @param opts.userMessage – the message of this turn, to avoid sending the brief twice
 */
export function buildStyleContextBlock(
    profile: UserStyleProfile | null,
    moodboard: ProjectMoodboard | null,
    opts: { userMessage?: string } = {},
): string {
    if (!profile && !moodboard) return "";

    const brief = moodboard?.projectBrief?.trim();
    const structuredBrief = isStructuredBrief(brief);
    const inherit = (moodboard?.inheritFromUser ?? true) && !structuredBrief;
    const tagProfile = inherit ? profile : null;

    const visual = resolveField(moodboard?.visualTags, tagProfile?.visualTags ?? [], inherit);
    const palette = resolveField(moodboard?.paletteTags, tagProfile?.paletteTags ?? [], inherit);
    const typography = resolveField(moodboard?.typographyTags, tagProfile?.typographyTags ?? [], inherit);
    const layout = resolveField(moodboard?.layoutTags, tagProfile?.layoutTags ?? [], inherit);
    const tone = resolveField(moodboard?.toneTags, tagProfile?.toneTags ?? [], inherit);
    const audience = resolveField(moodboard?.audienceTags, tagProfile?.audienceTags ?? [], inherit);
    const features = resolveField(moodboard?.featureTags, tagProfile?.featureTags ?? [], inherit);
    const references = resolveField(moodboard?.referenceTags, tagProfile?.referenceTags ?? [], inherit);
    // eraTags are project-only (no user-profile equivalent)
    const era = moodboard?.eraTags ?? [];

    const message = normalizeText(opts.userMessage ?? "");
    const briefIsThisMessage = Boolean(brief && message && message.includes(normalizeText(brief).slice(0, 1200)));
    const knownText = normalizeText(`${brief ?? ""} ${opts.userMessage ?? ""}`);

    const lines: string[] = ["## STYLE CONTEXT"];

    // Moodboard / project-specific context fields
    if (brief && !briefIsThisMessage) lines.push(`Project brief: ${brief}`);
    if (moodboard?.targetBusiness && !alreadyStated(moodboard.targetBusiness, knownText)) {
        lines.push(`Target audience: ${moodboard.targetBusiness}`);
    }
    if (moodboard?.styleNotes && !alreadyStated(moodboard.styleNotes, knownText)) {
        lines.push(`Style notes: ${moodboard.styleNotes}`);
    }

    // User-level enrichment
    if (profile?.brandBio) lines.push(`Creator identity: ${profile.brandBio}`);
    if (profile?.preferredColorText) lines.push(`Color preference: ${profile.preferredColorText}`);

    // Tag blocks — only emit non-empty
    const tagBlocks: [string, string[]][] = [
        ["Visual style", visual],
        ["Palette", palette],
        ["Typography", typography],
        ["Layout", layout],
        ["Tone", tone],
        ["Audience", audience],
        ["Features", features],
        ["References", references],
        ["Era / Movement", era],
    ];

    for (const [label, tags] of tagBlocks) {
        const rendered = tagLabels(tags);
        if (rendered) lines.push(`${label}: ${rendered}`);
    }

    // If all we'd produce is the header line, suppress entirely
    if (lines.length === 1) return "";

    lines.push(
        "",
        "Use the style context above as a mandatory design constraint when generating or modifying the site.",
        "Do not ignore these preferences even if the user message doesn't explicitly reference them."
    );

    return lines.join("\n");
}
