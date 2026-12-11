import { describe, expect, it, vi } from "vitest";
import { CANONICAL_BRIEF_MAX_CHARS, guidedLaunchSchema, launchWorkspacePipelineSchema } from "@andy-code-cat/contracts";
import { LaunchGuidedProject } from "../LaunchGuidedProject";
import { LaunchWorkspacePipeline } from "../LaunchWorkspacePipeline";
import { UpdateProjectMoodboard } from "../UpdateProjectMoodboard";
import type { ProjectMoodboard } from "../../../domain/entities/ProjectMoodboard";

/**
 * B5 audit D1 + D2. A guided or Vibe launch writes the canonical brief (thousands of characters)
 * into `moodboard.projectBrief`; the Hub's Brief tab loads the whole moodboard and sends it back.
 * Every field the launch writes must therefore pass the moodboard contract, or the save is refused.
 */

const fill = (length: number, seed = "x") => seed.repeat(length).slice(0, length);

/** A Vibe-sized intake: the shape the prefill produces, giving a brief of a few thousand characters. */
const vibeIntake = {
    businessName: "Forno Rossi",
    presetId: "landing",
    sourceRequest: "Un sito per il forno di quartiere con orari, prodotti del giorno e prenotazione delle torte.",
    primaryGoal: "Far prenotare le torte per le feste e mostrare i prodotti del giorno a chi passa davanti.",
    audience: "Famiglie del quartiere, impiegati in pausa pranzo, clienti che ordinano per le feste di compleanno",
    tone: "Caldo e familiare",
    primaryCta: "Prenota una torta",
    styleHint: "Toni crema e marrone, fotografie dei prodotti, tipografia artigianale",
    projectSummary: fill(600, "Un forno di famiglia aperto dal 1962. "),
    contentStructure: fill(500, "Hero, prodotti, orari, prenotazioni. "),
    contentRequirements: fill(400, "Listino, foto, allergeni. "),
    functionalRequirements: fill(300, "Modulo di prenotazione. "),
    visualDirection: fill(300, "Carta, farina, luce calda. "),
    outputLanguage: "it",
};

/** Every intake field at its contract maximum: the bound the moodboard must accept. */
const maxIntake = guidedLaunchSchema.parse({
    businessName: fill(120, "B"),
    presetId: "landing",
    primaryGoal: fill(3000, "g"),
    audience: fill(1000, "a"),
    tone: fill(80, "t"),
    primaryCta: fill(120, "c"),
    styleHint: fill(1000, "s"),
    sourceRequest: fill(4000, "r"),
    projectSummary: fill(1600, "p"),
    contentStructure: fill(2400, "q"),
    contentRequirements: fill(2400, "w"),
    functionalRequirements: fill(2400, "f"),
    interactionModel: fill(1800, "i"),
    visualDirection: fill(1800, "v"),
    successCriteria: fill(1600, "k"),
    constraints: fill(1600, "n"),
    mustAvoid: fill(1200, "m"),
    contactInfo: Array.from({ length: 15 }, (_, i) => ({ key: fill(60, `${i}`), value: fill(200, "e") })),
    styleAttributes: Array.from({ length: 20 }, () => fill(80, "y")),
    outputLanguage: "it",
    attachmentNames: Array.from({ length: 30 }, () => fill(200, "z")),
});

function harness() {
    let stored: ProjectMoodboard | null = null;
    const moodboardRepository = {
        findByProjectId: vi.fn(async () => stored),
        initForProject: vi.fn(),
        deleteByProjectId: vi.fn(),
        upsert: vi.fn(async (projectId: string, userId: string, input: Record<string, unknown>) => {
            const now = new Date();
            stored = {
                id: "mb-1",
                projectId,
                userId,
                inheritFromUser: true,
                visualTags: [], paletteTags: [], typographyTags: [], layoutTags: [], toneTags: [],
                audienceTags: [], featureTags: [], sectorTags: [], referenceTags: [], eraTags: [],
                createdAt: now,
                updatedAt: now,
                ...(stored ?? {}),
                ...input,
            } as ProjectMoodboard;
            return stored;
        }),
    };
    const launch = new LaunchGuidedProject(
        moodboardRepository as never,
        { create: vi.fn(async () => ({ id: "conv-1" })) } as never,
        { execute: vi.fn(async () => ({ jobId: "job-1", rootPath: "/tmp/job-1" })) } as never,
    );
    const update = new UpdateProjectMoodboard(
        moodboardRepository as never,
        { findIdentityForUser: vi.fn(async () => ({ id: "p-1" })) } as never,
    );
    /** What the Hub's Brief tab does: load the whole moodboard and send it back, as JSON. */
    const hubSave = (edit: Record<string, unknown> = {}) =>
        update.execute("p-1", "u-1", JSON.parse(JSON.stringify({ ...stored, ...edit })));
    return { launch, hubSave, moodboard: () => stored, moodboardRepository };
}

describe("LaunchGuidedProject and the Hub's Brief save (B5 D1)", () => {
    it("a Vibe-sized launch leaves a moodboard the Hub can save back", async () => {
        const h = harness();
        await h.launch.execute({ userId: "u-1", projectId: "p-1", intake: guidedLaunchSchema.parse(vibeIntake) });
        expect(h.moodboard()!.projectBrief!.length).toBeGreaterThan(500);
        await expect(h.hubSave({ styleNotes: "Toni crema" })).resolves.toMatchObject({ styleNotes: "Toni crema" });
    });

    it("an intake at every contract maximum still leaves a saveable moodboard (brief, audience and style notes)", async () => {
        const h = harness();
        await h.launch.execute({ userId: "u-1", projectId: "p-1", intake: maxIntake });
        const written = h.moodboard()!;
        expect(written.projectBrief!.length).toBeLessThanOrEqual(CANONICAL_BRIEF_MAX_CHARS);
        expect(written.targetBusiness!.length).toBeGreaterThan(300);
        expect(written.styleNotes!.length).toBeGreaterThan(500);
        await expect(h.hubSave()).resolves.toMatchObject({ projectBrief: written.projectBrief });
    });

    it("an edited brief at the override maximum is also saveable", async () => {
        const h = harness();
        const override = launchWorkspacePipelineSchema.shape.briefOverride.unwrap();
        const longest = fill(CANONICAL_BRIEF_MAX_CHARS, "o");
        expect(override.safeParse(longest).success).toBe(true);
        await h.hubSave({ projectBrief: longest });
        expect(h.moodboard()!.projectBrief).toBe(longest);
    });
});

describe("LaunchWorkspacePipeline: the moodboard holds the brief the run certifies (B5 D2)", () => {
    it("with an edited brief, moodboard, returned brief and certified brief are the same text", async () => {
        const h = harness();
        const attachCanonicalBrief = vi.fn(async (_id: string, brief: { content: string }) => ({
            id: "run-1",
            modelLock: { effective: { providerId: "openrouter", modelId: "m" } },
            canonicalBrief: brief,
        }));
        const useCase = new LaunchWorkspacePipeline(
            h.launch,
            { createRun: vi.fn(async () => ({ id: "run-1", modelLock: { effective: { providerId: "openrouter", modelId: "m" } } })) } as never,
            { attachCanonicalBrief } as never,
        );
        const edited = "# PROJECT BRIEF — Forno Rossi\n\nSolo torte, niente pane. Testo rivisto dall'utente.";
        const intake = launchWorkspacePipelineSchema.parse({ ...vibeIntake, briefOverride: edited });

        const result = await useCase.execute({ userId: "u-1", projectId: "p-1", intake });

        const certified = attachCanonicalBrief.mock.calls[0]![1].content;
        expect(certified).toBe(edited);
        expect(h.moodboard()!.projectBrief).toBe(edited);
        expect(result.normalizedBrief).toBe(edited);
    });

    it("without an edit, the moodboard holds the derived brief the run certifies", async () => {
        const h = harness();
        const attachCanonicalBrief = vi.fn(async (_id: string, brief: { content: string }) => ({
            id: "run-1",
            modelLock: { effective: { providerId: "openrouter", modelId: "m" } },
            canonicalBrief: brief,
        }));
        const useCase = new LaunchWorkspacePipeline(
            h.launch,
            { createRun: vi.fn(async () => ({ id: "run-1", modelLock: { effective: { providerId: "openrouter", modelId: "m" } } })) } as never,
            { attachCanonicalBrief } as never,
        );
        await useCase.execute({ userId: "u-1", projectId: "p-1", intake: launchWorkspacePipelineSchema.parse(vibeIntake) });
        expect(h.moodboard()!.projectBrief).toBe(attachCanonicalBrief.mock.calls[0]![1].content);
        expect(h.moodboard()!.projectBrief).toContain("[SOURCE_REQUEST]");
    });
});
