import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ARCADE_GENERATOR, KIOSK_GUEST_RUN_PHASES, type KioskExperienceDto, type KioskPublicItemDto } from "@andy-code-cat/contracts";
import {
    kioskCreateLabel, kioskGeneratorOf, kioskGuestErrorKey, kioskGuestFeatures, kioskGuestRunBanner, kioskGuestRunPending, kioskItemAsProject, kioskItemRecords,
    kioskDraftHref, kioskDraftStateKey, kioskShelfEntries, kioskViewOf, readKioskGuestRuns, saveKioskGuestRuns, upsertKioskGuestRun,
} from "../kioskGuest";

const experience = (over: Partial<KioskExperienceDto> = {}): KioskExperienceDto => ({
    view: "arcade",
    guestCanSwitchView: false,
    cardFields: [],
    functions: ["leaderboards", "surprise", "create", "improve", "saves", "controls"],
    createLabel: "",
    guestCanCreate: false,
    generator: null,
    totem: { enabled: false, attractAfterSec: 60, resetAfterMin: 3, wakeLock: true },
    ...over,
});

const item = (over: Partial<KioskPublicItemDto> = {}): KioskPublicItemDto => ({
    projectId: "a".repeat(24),
    title: "Neon Cat",
    synopsis: "Jump.",
    tags: ["platform"],
    coverUrl: null,
    publicUrl: "/p/aa11bb22/",
    leaderboard: true,
    ...over,
});

describe("what a visitor may do", () => {
    it("offers Crea to guests only when the kiosk lets them, and always to its owner", () => {
        expect(kioskGuestFeatures(experience(), false)).toEqual({ create: false, surprise: false, leaderboards: true, controls: true });
        expect(kioskGuestFeatures(experience({ guestCanCreate: true }), false)).toMatchObject({ create: true, surprise: true });
        expect(kioskGuestFeatures(experience(), true)).toMatchObject({ create: true, surprise: true });
    });

    it("never offers improve or saves, and follows the kiosk's switches", () => {
        const features = kioskGuestFeatures(experience({ guestCanCreate: true, functions: ["create", "improve", "saves"] }), false);
        expect(features).toEqual({ create: true, surprise: false, leaderboards: false, controls: false });
        expect(Object.keys(features)).not.toContain("improve");
        expect(Object.keys(features)).not.toContain("saves");
    });

    it("shows the owner's view unless guests may switch", () => {
        expect(kioskViewOf(experience({ view: "libreria" }), "arcade")).toBe("libreria");
        expect(kioskViewOf(experience({ view: "libreria", guestCanSwitchView: true }), "arcade")).toBe("arcade");
        expect(kioskViewOf(experience({ view: "libreria", guestCanSwitchView: true }), null)).toBe("libreria");
    });

    it("uses the kiosk's generator and call to action, else the defaults", () => {
        expect(kioskGeneratorOf(experience())).toBe(ARCADE_GENERATOR);
        expect(kioskCreateLabel(experience({ createLabel: "  " }), "Crea nuovo")).toBe("Crea nuovo");
        expect(kioskCreateLabel(experience({ createLabel: "Crea il tuo gioco" }), "Crea nuovo")).toBe("Crea il tuo gioco");
    });

    it("puts the Crea card first only when the visitor may create", () => {
        expect(kioskShelfEntries([item()], true).map((entry) => entry.kind)).toEqual(["create", "item"]);
        expect(kioskShelfEntries([item()], false).map((entry) => entry.kind)).toEqual(["item"]);
    });

    it("puts the owner's work in progress after Crea and before the published items; none unless given", () => {
        const draft = { projectId: "b".repeat(24), title: "Bozza", synopsis: "", coverUrl: null, state: "draft" as const, updatedAt: "2026-12-09T10:00:00.000Z" };
        expect(kioskShelfEntries([item()], true, [draft]).map((entry) => entry.kind)).toEqual(["create", "draft", "item"]);
        expect(kioskShelfEntries([item()], false, [draft]).map((entry) => entry.kind)).toEqual(["draft", "item"]);
        expect(kioskShelfEntries([item()], false).some((entry) => entry.kind === "draft")).toBe(false);
    });

    it("opens an In sviluppo card in the workspace and words its state", () => {
        expect(kioskDraftHref("b".repeat(24))).toBe(`/workspace/${"b".repeat(24)}`);
        expect(kioskDraftStateKey("draft")).toBe("kiosk.inProgressDraft");
        expect(kioskDraftStateKey("update")).toBe("kiosk.inProgressUpdate");
    });

    it("words a refusal by its code, never with the server's text", () => {
        // Caps and the owner's credit read neutrally (C2): never that the operator ran out.
        expect(kioskGuestErrorKey("KIOSK_GUEST_UNAVAILABLE")).toBe("kioskGuest.error.unavailable");
        expect(kioskGuestErrorKey("KIOSK_GUEST_QUOTA_REACHED")).toBe("kioskGuest.error.unavailable");
        expect(kioskGuestErrorKey("KIOSK_GUEST_SPEND_CAP_REACHED")).toBe("kioskGuest.error.unavailable");
        expect(kioskGuestErrorKey("KIOSK_RATE_LIMITED")).toBe("kioskGuest.error.busy");
        expect(kioskGuestErrorKey("KIOSK_GUEST_TICKET_INVALID")).toBe("kioskGuest.error.expired");
        expect(kioskGuestErrorKey("SOMETHING_ELSE")).toBe("kioskGuest.error.generic");
    });
});

describe("kiosk items in the Arcade shell", () => {
    it("reads an item as a game with its public fields only", () => {
        const project = kioskItemAsProject(item({ publishedAt: "2026-12-01T10:00:00.000Z", costEur: 0.42 }));
        expect(project).toMatchObject({ id: "a".repeat(24), name: "Neon Cat", createdAt: "2026-12-01T10:00:00.000Z", totalCostEur: 0.42, ownerUserId: "" });
        expect(project.siteMeta).toMatchObject({ synopsis: "Jump.", tags: ["platform"] });
        expect(project.publishedUrl).toBeUndefined();
        expect(project.activeThumbnailSnapshotId).toBeUndefined();
    });

    it("has no date or cost when the kiosk does not show them", () => {
        const project = kioskItemAsProject(item());
        expect(project.createdAt).toBe("");
        expect(project).not.toHaveProperty("totalCostEur");
    });

    it("turns the records the kiosk sends into the best-score summary", () => {
        const records = kioskItemRecords([item({ record: { player: "ADA", score: 900 } }), item({ projectId: "b".repeat(24), record: null }), item({ projectId: "c".repeat(24) })]);
        expect([...records.keys()]).toEqual(["a".repeat(24)]);
        expect(records.get("a".repeat(24))?.best).toMatchObject({ player: "ADA", score: 900 });
    });
});

describe("the guest's runs for the visit", () => {
    it("keeps the newest first, replaces a run's progress, and polls only unfinished runs", () => {
        const first = upsertKioskGuestRun([], { runId: "r1", ticket: "t1", phase: "working" });
        const second = upsertKioskGuestRun(first, { runId: "r2", ticket: "t2", phase: "working" });
        const updated = upsertKioskGuestRun(second, { runId: "r1", ticket: "t1", phase: "ready" });
        expect(updated.map((run) => run.runId)).toEqual(["r1", "r2"]);
        expect(updated.filter(kioskGuestRunPending).map((run) => run.runId)).toEqual(["r2"]);
    });

    it("keeps polling a run waiting for the owner's approval, and stops once the owner decided", () => {
        expect(kioskGuestRunPending({ phase: "pending" })).toBe(true);
        for (const phase of ["ready", "rejected", "unavailable", "failed"] as const) expect(kioskGuestRunPending({ phase }), phase).toBe(false);
    });

    it("maps every phase to its banner line: ready only when guests see it, closable once the run is done", () => {
        expect(kioskGuestRunBanner("working")).toEqual({ key: "kioskGuest.phase.working", mark: "⏳", dismissible: false });
        expect(kioskGuestRunBanner("pending")).toMatchObject({ key: "kioskGuest.phase.pending", dismissible: true });
        expect(kioskGuestRunBanner("ready")).toMatchObject({ key: "kioskGuest.phase.ready", mark: "✨" });
        expect(kioskGuestRunBanner("rejected")).toMatchObject({ key: "kioskGuest.phase.rejected", dismissible: true });
        expect(kioskGuestRunBanner("unavailable")).toMatchObject({ key: "kioskGuest.phase.unavailable", dismissible: true });
        expect(kioskGuestRunBanner("failed")).toMatchObject({ key: "kioskGuest.phase.failed", mark: "⚠️" });
    });

    it("has a text in both languages for every phase and for a full queue", () => {
        for (const file of ["it.json", "en.json"].map((name) => path.resolve(__dirname, "../../../i18n", name))) {
            const dict = JSON.parse(readFileSync(file, "utf8")) as { kioskGuest: { phase: Record<string, string>; error: Record<string, string> } };
            for (const phase of KIOSK_GUEST_RUN_PHASES) expect(dict.kioskGuest.phase[phase], `${file} ${phase}`).toBeTruthy();
            expect(dict.kioskGuest.error[kioskGuestErrorKey("KIOSK_GUEST_QUEUE_FULL").split(".").at(-1)!]).toBeTruthy();
        }
    });

    it("reads a run kept by the earlier page as waiting for approval", () => {
        const storage = { getItem: () => JSON.stringify([{ runId: "r", ticket: "t", phase: "awaitingApproval" }]) };
        expect(readKioskGuestRuns("old", storage)).toEqual([{ runId: "r", ticket: "t", phase: "pending" }]);
    });

    it("stores them per kiosk and ignores anything malformed", () => {
        const store = new Map<string, string>();
        const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
        saveKioskGuestRuns("fiera", [{ runId: "r1", ticket: "t1", phase: "ready" }], storage);
        expect(readKioskGuestRuns("fiera", storage)).toEqual([{ runId: "r1", ticket: "t1", phase: "ready" }]);
        expect(readKioskGuestRuns("other", storage)).toEqual([]);
        store.set("andy-kiosk-guest-runs:v1:bad", "{not json");
        expect(readKioskGuestRuns("bad", storage)).toEqual([]);
        store.set("andy-kiosk-guest-runs:v1:odd", JSON.stringify([{ runId: 1 }, null, { runId: "r", ticket: "t", phase: "working" }]));
        expect(readKioskGuestRuns("odd", storage)).toEqual([{ runId: "r", ticket: "t", phase: "working" }]);
    });
});
