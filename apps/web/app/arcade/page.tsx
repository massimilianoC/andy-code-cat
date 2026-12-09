"use client";

/**
 * Andy Arcade (docs/specs/ARCADE_MODE_MVP.md): the same platform, seen as a game console.
 *
 * A mode is a shell over the shared core, not a fork: it lists only the projects made with the
 * game presets, plays their active version in a sandboxed frame with the Arcade SDK, keeps per-game
 * leaderboards through the platform capability, and creates new games through the normal
 * background Vibe run. Everything is reachable with touch, a keyboard or a gamepad.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
    ARCADE_GENERATOR, BACKGROUND_RUN_TERMINAL_STATUSES, buildGeneratorPrompt, generatorPresetId,
    type BackgroundRunDto, type GeneratorConfig, type GeneratorSelection, type KioskFunction, type LeaderboardEntryDto, type LeaderboardProjectSummaryDto,
} from "@andy-code-cat/contracts";
import { getMyDefaultKiosk } from "@/lib/api/kiosks";
import { composerProposalPrompt } from "@/lib/generators/composer";
import { getToken } from "@/lib/token-store";
import { listProjects, renameProject, updateProject, type Project } from "@/lib/api/projects";
import { discardPendingProjectOnExit } from "@/lib/api/recovery";
import { listBackgroundRuns, startBackgroundRun } from "@/lib/api/backgroundRuns";
import { prefillGuidedDraft } from "@/lib/api/vibecore";
import { isGenericProjectName } from "@andy-code-cat/contracts";
import {
    deleteArcadeSave, getLeaderboard, getLeaderboardSummary, getPreviewSnapshot, listArcadeSaves, loadArcadeSave, putArcadeSave, submitLeaderboardScore,
} from "@/lib/api/arcade";
import { ArcadeSaveBridge } from "@/lib/arcade/arcadeSaveBridge";
import { inputGuardPassed, scoreEntryCommand } from "@/lib/arcade/scoreEntry";
import { ARCADE_HANG_AFTER_MS, ARCADE_MAX_REPORTED_ERRORS } from "@andy-code-cat/contracts";
import { buildPreviewDoc } from "@/lib/preview/buildPreviewDoc";
import { ArcadeLibrary, type ArcadeLibraryHandle } from "@/components/arcade/ArcadeLibrary";
import { ArcadeImproveSheet, type ArcadeImproveSheetHandle } from "@/components/arcade/ArcadeImproveSheet";
import type { ArcadeGameIssue } from "@/lib/arcade/improve";
import { shelfGames } from "@/lib/arcade/library";
import { ArcadeInitialsEntry } from "@/components/arcade/ArcadeInitialsEntry";
import { ArcadeLeaderboardSheet, ArcadePauseMenu, PAUSE_ITEMS, type PauseItem } from "@/components/arcade/ArcadeSheets";
import { ARCADE_SHELL_SOURCE, parseArcadeGameMessage, type ArcadeGameConfig } from "@/lib/arcade/arcadeRuntime";
import {
    ACTION_KEY, ARCADE_ACTIONS, DEFAULT_BINDINGS, connectedPads, forwardedGameKey, describeBinding, detectBinding, loadBindings, saveBindings,
    useArcadeGamepad, type ArcadeAction, type GamepadBindings,
} from "@/lib/arcade/gamepad";
import {
    ARCADE_PROMPT_PREFIX, arcadeGuideOptions, arcadeModelOptions, arcadeRunModel, isArcadeProject, loadArcadeGuide,
    loadArcadeModel, saveArcadeGuide, saveArcadeModel,
} from "@/lib/arcade/arcadeRecipe";
import { validGuideId } from "@/lib/projectGuide";
import { getLlmProviders, type LlmProviderCatalogDto } from "@/lib/api/llm";
import type { ModelRef } from "@/components/dashboard-v2/modelChoice";
import {
    normaliseInitials, readRecentGames, readRecentPlayers, rememberPlayedGame, rememberPlayer, stepInitial, typeInitial,
} from "@/lib/arcade/shelf";

type View = "library" | "play" | "controls";
type Sheet = { project: Project; entries: LeaderboardEntryDto[] | null; highlightId?: string; rank?: number; mode: "shelf" | "gameover" | "pause" };

const KEY_TO_ACTION: Record<string, ArcadeAction> = {
    ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
    Enter: "start", Space: "a", Escape: "b", Backspace: "b", KeyX: "x", KeyY: "y", KeyP: "y",
};
const KEYBOARD_LABEL: Record<ArcadeAction, string> = {
    up: "W / ↑", down: "S / ↓", left: "A / ←", right: "D / →", a: "Space", b: "Shift", x: "K", y: "P", start: "Enter", select: "Esc Esc",
};

function isTerminal(run: BackgroundRunDto) {
    return (BACKGROUND_RUN_TERMINAL_STATUSES as readonly string[]).includes(run.status);
}

function useCoarsePointer(): boolean {
    const [coarse, setCoarse] = useState(false);
    useEffect(() => {
        const query = window.matchMedia("(pointer: coarse)");
        const update = () => setCoarse(query.matches || navigator.maxTouchPoints > 0);
        update();
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);
    return coarse;
}

function usePortrait(): boolean {
    const [portrait, setPortrait] = useState(false);
    useEffect(() => {
        const query = window.matchMedia("(orientation: portrait)");
        const update = () => setPortrait(query.matches);
        update();
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);
    return portrait;
}

async function enterFullscreen() {
    try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen({ navigationUI: "hide" });
        }
    } catch { /* iPhone Safari and embedded browsers: the page simply stays as it is */ }
}

async function leaveFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* already gone */ }
}

export default function ArcadePage() {
    const router = useRouter();
    const { t, i18n } = useTranslation();
    const touch = useCoarsePointer();
    const portrait = usePortrait();
    const [token, setToken] = useState<string | null>(null);
    const [view, setView] = useState<View>("library");
    const [projects, setProjects] = useState<Project[]>([]);
    const [runs, setRuns] = useState<BackgroundRunDto[]>([]);
    const [best, setBest] = useState<Map<string, LeaderboardProjectSummaryDto>>(new Map());
    const [recentGames, setRecentGames] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const [ready, setReady] = useState<{ projectId: string; name: string } | null>(null);
    const forgingIds = useRef<Set<string>>(new Set());
    // "Migliora questo gioco": the open report, the turns improving a game, and what the last game
    // of each project measured (errors, a freeze), kept after leaving it for a report from the shelf.
    const [improve, setImprove] = useState<{ project: Project; issues: ArcadeGameIssue[]; hung: boolean } | null>(null);
    const improveRef = useRef<ArcadeImproveSheetHandle>(null);
    const [improving, setImproving] = useState<Set<string>>(new Set());
    const improvingRuns = useRef<Map<string, string>>(new Map()); // run id → project id
    const lastSession = useRef<Map<string, { issues: ArcadeGameIssue[]; hung: boolean }>>(new Map());
    const [improved, setImproved] = useState<{ projectId: string; name: string } | null>(null);

    // Play
    const [game, setGame] = useState<Project | null>(null);
    const [gameDoc, setGameDoc] = useState<string | null>(null);
    const [gameKey, setGameKey] = useState(0);
    const [gameConfig, setGameConfig] = useState<ArcadeGameConfig | null>(null);
    const [rotateDismissed, setRotateDismissed] = useState(false);
    const frameRef = useRef<HTMLIFrameElement>(null);
    /** When the score entry or a sheet last opened: input right after it belongs to the game (scoreEntry.ts). */
    const inputOpenedAt = useRef(0);
    /** SDK v4 says it is alive every second; a silent game can be left (ARCADE_SDK.md "Exit"). */
    const lastAliveAt = useRef(0);
    const gameSdkVersion = useRef(0);
    const [hung, setHung] = useState(false);
    const [gameErrors, setGameErrors] = useState<Array<{ kind: "script" | "blocked"; message: string; line?: number }>>([]);
    const [errorsOpen, setErrorsOpen] = useState(false);
    const [paused, setPaused] = useState(false);
    const [pauseFocus, setPauseFocus] = useState(0);
    const [pendingScore, setPendingScore] = useState<number | null>(null);
    const [initials, setInitials] = useState("AAA");
    const [initialsSlot, setInitialsSlot] = useState(0);
    const [recentPlayers, setRecentPlayers] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);

    // New game (the composer lives in the library: components/arcade/ArcadeLibrary.tsx)
    const libraryRef = useRef<ArcadeLibraryHandle>(null);
    const [creating, setCreating] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    // Model of the whole run, as on the Vibe home: Automatico (the platform default, named) or a choice.
    const [providers, setProviders] = useState<LlmProviderCatalogDto[]>([]);
    const [activeProvider, setActiveProvider] = useState<string | undefined>(undefined);
    const [modelChoice, setModelChoice] = useState<ModelRef | null>(null);
    const modelOptions = useMemo(() => arcadeModelOptions(providers, activeProvider), [providers, activeProvider]);
    const modelIndex = Math.max(0, modelOptions.findIndex((option) => modelChoice
        ? option.ref?.provider === modelChoice.provider && option.ref?.model === modelChoice.model
        : option.ref === null));
    // "Linee guida" (KIOSK_MODE.md §9.1): a guide project the new game inherits brief, style and
    // brand from, or none. The owner's live non-game projects; null until the list has loaded.
    const [guideProjects, setGuideProjects] = useState<Project[] | null>(null);
    const [guideChoice, setGuideChoice] = useState<string | null>(null);
    const guideId = guideProjects ? validGuideId(guideChoice, guideProjects) : null;

    // Controls
    const [remap, setRemap] = useState<{ padIndex: number; step: number; bindings: GamepadBindings } | null>(null);
    const [pads, setPads] = useState<Gamepad[]>([]);

    const lang = i18n.language?.startsWith("en") ? "en" : "it";

    // The default kiosk (KIOSK_MODE.md §12.6): its functions, generator and button text. Unreadable
    // (an older API, an error): the Arcade as it always was, every function on.
    const [arcadeKiosk, setArcadeKiosk] = useState<{ generator: GeneratorConfig; functions: KioskFunction[]; createLabel: string } | null>(null);
    useEffect(() => {
        if (!token) return;
        let live = true;
        void getMyDefaultKiosk(token)
            .then(({ kiosk }) => { if (live) setArcadeKiosk({ generator: kiosk.settings.generator ?? ARCADE_GENERATOR, functions: kiosk.settings.functions, createLabel: kiosk.settings.createLabel }); })
            .catch(() => { if (live) setArcadeKiosk(null); });
        return () => { live = false; };
    }, [token]);
    const generator = arcadeKiosk?.generator ?? ARCADE_GENERATOR;
    const offers = useCallback((name: KioskFunction) => !arcadeKiosk || arcadeKiosk.functions.includes(name), [arcadeKiosk]);
    const pauseItems = useMemo(() => PAUSE_ITEMS.filter((item) => (item !== "improve" || offers("improve")) && (item !== "leaderboard" || offers("leaderboards"))), [offers]);

    useEffect(() => {
        const tok = getToken();
        if (!tok) { router.replace("/login"); return; }
        setToken(tok);
        const players = readRecentPlayers();
        setRecentPlayers(players);
        setInitials(players[0] ?? "AAA");
        setRecentGames(readRecentGames());
    }, [router]);

    const loadLibrary = useCallback(async (tok: string) => {
        try {
            const [{ projects: all }, { runs: recent }, summary] = await Promise.all([
                listProjects(tok),
                listBackgroundRuns(tok, 20),
                getLeaderboardSummary(tok).catch(() => ({ games: [] as LeaderboardProjectSummaryDto[] })),
            ]);
            const games = all.filter(isArcadeProject);
            setProjects(games);
            // Not the draft a "Sorprendimi" proposal is being written on: it becomes the game.
            setGuideProjects(arcadeGuideOptions(all).filter((project) => project.id !== proposalProjectRef.current));
            // Workspace turns on a game ("Migliora questo gioco", or a chat message in the workspace).
            const gameIds = new Set(games.map((project) => project.id));
            const turns = recent.filter((run) => run.kind === "turn" && gameIds.has(run.projectId));
            const doneTurn = turns.find((run) => run.status === "done" && improvingRuns.current.has(run.id));
            if (doneTurn) setImproved({ projectId: doneTurn.projectId, name: games.find((g) => g.id === doneTurn.projectId)?.name ?? "" });
            const liveTurns = turns.filter((run) => !isTerminal(run));
            improvingRuns.current = new Map(liveTurns.map((run) => [run.id, run.projectId]));
            setImproving(new Set(liveTurns.map((run) => run.projectId)));
            const arcadeRuns = recent.filter((run) => run.prompt.startsWith(ARCADE_PROMPT_PREFIX));
            // A run that was forging and is now done: tell the player, wherever they are.
            const landed = arcadeRuns.find((run) => run.status === "done" && forgingIds.current.has(run.id));
            if (landed) setReady({ projectId: landed.projectId, name: landed.projectName ?? t("arcade.newGame") });
            forgingIds.current = new Set(arcadeRuns.filter((run) => !isTerminal(run)).map((run) => run.id));
            setRuns(arcadeRuns);
            setBest(new Map(summary.games.map((row) => [row.projectId, row])));
            setError(null);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => { if (token) void loadLibrary(token); }, [token, loadLibrary]);

    const forging = useMemo(() => runs.filter((run) => !isTerminal(run)), [runs]);
    const improvingAny = improving.size > 0;
    const failedRecently = useMemo(() => runs.filter((run) => run.status === "failed").slice(0, 2), [runs]);

    // While a game is being made, refresh the shelf until it lands (also while playing another one).
    useEffect(() => {
        if (!token || (!forging.length && !improvingAny)) return;
        const timer = window.setInterval(() => void loadLibrary(token), 8000);
        return () => window.clearInterval(timer);
    }, [token, forging.length, improvingAny, loadLibrary]);

    const postToGame = useCallback((message: Record<string, unknown>) => {
        frameRef.current?.contentWindow?.postMessage({ source: ARCADE_SHELL_SOURCE, ...message }, "*");
    }, []);

    const openGame = useCallback(async (project: Project) => {
        if (!token) return;
        if (!project.activeSnapshotId) { setNotice(t("arcade.noVersion")); return; }
        if (touch) void enterFullscreen(); // still inside the tap that opened the game
        setSheet(null);
        setGame(project);
        setGameDoc(null);
        setGameConfig(null);
        setRotateDismissed(false);
        setPaused(false);
        setPendingScore(null);
        setView("play");
        setRecentGames(rememberPlayedGame(project.id));
        try {
            const { snapshot } = await getPreviewSnapshot(token, project.id, project.activeSnapshotId);
            // Inside the shell every game gets the Arcade SDK, also one that never names it.
            const { doc } = buildPreviewDoc(snapshot.artifacts.html, snapshot.artifacts.css, snapshot.artifacts.js, undefined, { forceModules: ["arcade"] });
            setGameDoc(doc);
            setGameKey((key) => key + 1);
        } catch (e) {
            setNotice(e instanceof Error ? e.message : String(e));
            setView("library");
        }
    }, [token, t, touch]);

    const resetGameWatch = useCallback(() => {
        setHung(false);
        setGameErrors([]);
        setErrorsOpen(false);
        gameSdkVersion.current = 0;
        lastAliveAt.current = Date.now();
    }, []);

    const backToLibrary = useCallback(() => {
        if (game) lastSession.current.set(game.id, { issues: gameErrors, hung });
        resetGameWatch();
        void leaveFullscreen();
        setView("library");
        setGame(null);
        setGameDoc(null);
        setGameConfig(null);
        setPaused(false);
        setPendingScore(null);
        setSheet(null);
        if (token) void loadLibrary(token);
    }, [token, loadLibrary, resetGameWatch, game, gameErrors, hung]);

    const restartGame = useCallback(() => {
        resetGameWatch();
        setPendingScore(null);
        setSheet(null);
        setPaused(false);
        setGameConfig(null);
        setGameKey((key) => key + 1);
    }, [resetGameWatch]);

    const showBoard = useCallback(async (project: Project, mode: Sheet["mode"], extra?: Partial<Sheet>) => {
        inputOpenedAt.current = Date.now();
        setSheet({ project, entries: extra?.entries ?? null, highlightId: extra?.highlightId, rank: extra?.rank, mode });
        if (extra?.entries || !token) return;
        try {
            const { entries } = await getLeaderboard(token, project.id);
            setSheet((current) => (current?.project.id === project.id ? { ...current, entries } : current));
        } catch {
            setSheet((current) => (current?.project.id === project.id ? { ...current, entries: [] } : current));
        }
    }, [token]);

    const pauseGame = useCallback(() => {
        if (paused) return;
        postToGame({ type: "pause" });
        setPaused(true);
        setPauseFocus(0);
        frameRef.current?.blur();
        window.focus();
    }, [paused, postToGame]);

    const resumeGame = useCallback(() => {
        setPaused(false);
        setSheet(null);
        postToGame({ type: "resume" });
        frameRef.current?.focus();
    }, [postToGame]);

    const choosePause = useCallback((item: PauseItem) => {
        if (item === "resume") resumeGame();
        if (item === "restart") restartGame();
        if (item === "leaderboard" && game) void showBoard(game, "pause");
        if (item === "improve" && game) setImprove({ project: game, issues: gameErrors, hung });
        if (item === "fullscreen") void (document.fullscreenElement ? leaveFullscreen() : enterFullscreen());
        if (item === "shelf") backToLibrary();
    }, [resumeGame, restartGame, game, showBoard, backToLibrary, gameErrors, hung]);

    const sendKey = useCallback((action: ArcadeAction, down: boolean) => {
        const code = ACTION_KEY[action];
        if (code) postToGame({ type: "key", code, down });
    }, [postToGame]);

    const submitScore = useCallback(async (name?: string) => {
        if (!token || !game || pendingScore === null || saving) return;
        const player = normaliseInitials(name ?? initials);
        setRecentPlayers(rememberPlayer(player));
        setInitials(player);
        setSaving(true);
        try {
            const result = await submitLeaderboardScore(token, game.id, { player, score: pendingScore });
            void showBoard(game, "gameover", { entries: result.top, highlightId: result.entry.id, rank: result.rank });
        } catch (e) {
            setNotice(e instanceof Error ? e.message : String(e));
            void showBoard(game, "gameover");
        } finally {
            setSaving(false);
            setPendingScore(null);
        }
    }, [token, game, pendingScore, saving, initials, showBoard]);

    const skipScore = useCallback(() => {
        setPendingScore(null);
        if (game) void showBoard(game, "gameover");
    }, [game, showBoard]);

    // A game that stopped saying it is alive (SDK v4) is offered to be left or restarted. Only while
    // the page is visible: a hidden tab throttles the game's timers.
    useEffect(() => {
        if (view !== "play" || !gameDoc) return;
        lastAliveAt.current = Date.now();
        const onVisible = () => { if (document.visibilityState === "visible") lastAliveAt.current = Date.now(); };
        document.addEventListener("visibilitychange", onVisible);
        const timer = setInterval(() => {
            if (gameSdkVersion.current < 4 || document.visibilityState !== "visible") return;
            if (Date.now() - lastAliveAt.current > ARCADE_HANG_AFTER_MS) {
                setHung(true);
                frameRef.current?.blur();
                window.focus();
            }
        }, 1_000);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [view, gameDoc, gameKey]);

    // Saves of the game being played, for the player signed in (one bridge per game).
    const gameId = game?.id ?? null;
    const saveBridge = useMemo(() => {
        // Saves off in the default kiosk: the game is told at once and plays without them.
        if (!token || !gameId || !offers("saves")) return null;
        return new ArcadeSaveBridge({
            list: () => listArcadeSaves(token, gameId),
            load: (key) => loadArcadeSave(token, gameId, key),
            put: (key, value, revision) => putArcadeSave(token, gameId, key, value, revision),
            remove: (key, revision) => deleteArcadeSave(token, gameId, key, revision),
        });
    }, [token, gameId, offers]);

    // Messages from the game frame: only from our own frame, only well-formed.
    useEffect(() => {
        const onMessage = (event: MessageEvent) => {
            if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
            const message = parseArcadeGameMessage(event.data);
            if (!message) return;
            if (message.type === "ready") {
                frameRef.current.focus();
                gameSdkVersion.current = message.version;
                lastAliveAt.current = Date.now();
            }
            if (message.type === "alive") {
                lastAliveAt.current = Date.now();
                setHung(false);
            }
            if (message.type === "error") {
                console.warn(`[arcade] game ${message.kind} error: ${message.message}${message.line ? ` (line ${message.line})` : ""}`);
                setGameErrors((current) => current.length >= ARCADE_MAX_REPORTED_ERRORS ? current : [...current, { kind: message.kind, message: message.message, line: message.line }]);
            }
            if (message.type === "exit") backToLibrary();
            if (message.type === "menu") pauseGame();
            if (message.type === "haptic") navigator.vibrate?.(message.ms);
            if (message.type === "save" || message.type === "load" || message.type === "remove") {
                if (!saveBridge) {
                    postToGame({ type: "saveResult", id: message.id, ok: false, code: "STATE_UNAVAILABLE" });
                } else {
                    void saveBridge.handle(message).then((result) => postToGame(result));
                }
            }
            if (message.type === "config") {
                setGameConfig(message.config);
                if (message.config.orientation !== "any" && document.fullscreenElement) {
                    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
                    orientation.lock?.(message.config.orientation).catch(() => undefined);
                }
            }
            if (message.type === "score" && pendingScore === null && !sheet) {
                setPaused(false);
                inputOpenedAt.current = Date.now();
                setPendingScore(message.score);
                setInitialsSlot(0);
                frameRef.current.blur();
                window.focus();
            }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [backToLibrary, pauseGame, pendingScore, sheet, saveBridge, postToGame]);

    useEffect(() => {
        if (!token) return;
        setModelChoice(loadArcadeModel());
        setGuideChoice(loadArcadeGuide());
        let cancelled = false;
        void getLlmProviders(token)
            .then((response) => {
                if (cancelled) return;
                setProviders(response.providers ?? []);
                setActiveProvider(response.activeProvider);
            })
            .catch(() => { if (!cancelled) setProviders([]); });
        return () => { cancelled = true; };
    }, [token]);

    const turnModel = useCallback((delta: number) => {
        if (modelOptions.length === 0) return;
        const next = modelOptions[(modelIndex + delta + modelOptions.length) % modelOptions.length]!;
        setModelChoice(next.ref);
        saveArcadeModel(next.ref);
    }, [modelOptions, modelIndex]);

    const chooseGuide = useCallback((projectId: string | null) => {
        setGuideChoice(projectId);
        saveArcadeGuide(projectId);
    }, []);
    // A stored guide that is no longer among the owner's projects (deleted, or now has a guide) goes.
    useEffect(() => {
        if (guideProjects && guideChoice && !guideId) chooseGuide(null);
    }, [guideProjects, guideChoice, guideId, chooseGuide]);

    // One run, with the model of the model reel: the same background Vibe run as before.
    // "Surprise me" spun the reels in the composer; the surprise line leaves title and story to the run's brief.
    // "Sorprendimi": after the reels stop, Andy drafts a title and a story for the drawn recipe with
    // the Vibe prefill the home already uses. The prefill bills a project of the caller's: the first
    // proposal creates it, later proposals reuse it, and "Crea" hands it to the run, which turns it
    // into the game (preset, name, versions). Abandoned — the player leaves the Arcade without
    // pressing Crea — it is discarded (owner, 2026-12-07), through the guarded discard: the server
    // refuses a project that already has a version.
    const proposalProjectRef = useRef<string | null>(null);
    /** The guide the proposal's draft was given (null = none). */
    const proposalGuideRef = useRef<string | null>(null);
    const tokenRef = useRef(token);
    tokenRef.current = token;
    const discardProposal = useCallback(() => {
        const projectId = proposalProjectRef.current;
        proposalProjectRef.current = null;
        proposalGuideRef.current = null;
        if (projectId && tokenRef.current) discardPendingProjectOnExit(tokenRef.current, projectId);
    }, []);
    const leaveArcade = useCallback(() => {
        discardProposal();
        router.push("/dashboard");
    }, [discardProposal, router]);
    // Tab closed or reloaded, or the app bar's links: the page goes away without the exit button.
    useEffect(() => {
        window.addEventListener("pagehide", discardProposal);
        return () => { window.removeEventListener("pagehide", discardProposal); discardProposal(); };
    }, [discardProposal]);
    // The player's own text is the seed Andy improves (composerProposalPrompt, the request a kiosk guest's proposal gets too).
    const proposeGame = useCallback(async (values: Record<string, string>, seed: string): Promise<{ title: string; story: string } | null> => {
        if (!token) return null;
        try {
            const model = arcadeRunModel(modelChoice, providers, activeProvider);
            const result = await prefillGuidedDraft(token, {
                prompt: composerProposalPrompt(generator, values, seed, lang),
                projectId: proposalProjectRef.current ?? undefined,
                generationMode: "auto",
                uiLanguage: lang,
                provider: model?.provider,
                model: model?.model,
                // Title and story only: a short prompt and a small answer instead of the full brief
                // (26–37 s before). "Crea" starts a run that drafts the full brief itself.
                variant: "proposal",
                // The proposal already follows the guide: the server sets it on the draft before the
                // brief, and clears it (null) when a new proposal on the same draft is asked without one.
                parentProjectId: guideId,
            });
            if (result.projectId) proposalProjectRef.current = result.projectId;
            proposalGuideRef.current = guideId;
            if (result.skipped) return null;
            const title = isGenericProjectName(result.draft.businessName) ? "" : result.draft.businessName.trim();
            const story = (result.draft.projectSummary || result.draft.primaryGoal || "").trim();
            // The draft project is named after the prompt ("Vibe draft — …"): give it the proposed
            // title, so the "being written" row reads as the game. Best effort.
            if (title && result.projectId) void renameProject(token, result.projectId, title.slice(0, 120)).catch(() => undefined);
            return title || story ? { title, story } : null;
        } catch {
            return null;
        }
    }, [token, modelChoice, providers, activeProvider, lang, guideId, generator]);

    const startArcadeRun = useCallback(async (prompt: string, projectId?: string, presetId?: string): Promise<boolean> => {
        if (!token || creating) return false;
        setCreating(true);
        try {
            const model = arcadeRunModel(modelChoice, providers, activeProvider);
            // The proposal's draft got the guide chosen then; "Nessuna" chosen since clears it (the
            // run only sets a guide, it never removes one).
            if (projectId && !guideId && proposalGuideRef.current) await updateProject(token, projectId, { parentProjectId: null });
            await startBackgroundRun(token, {
                prompt, uiLanguage: lang, generationMode: "auto", provider: model?.provider, model: model?.model,
                ...(projectId ? { projectId } : {}),
                ...(presetId ? { presetId } : {}),
                ...(guideId ? { parentProjectId: guideId } : {}),
            });
            if (projectId) { proposalProjectRef.current = null; proposalGuideRef.current = null; }
            setNotice(t("arcade.forgingStarted"));
            await loadLibrary(token);
            return true;
        } catch (e) {
            setNotice(e instanceof Error ? e.message : String(e));
            return false;
        } finally {
            setCreating(false);
        }
    }, [token, creating, lang, t, loadLibrary, modelChoice, providers, activeProvider, guideId]);

    // With Andy's proposal in the brief, the run gets that title and story as the player's idea (the
    // surprise line would ask it to invent new ones) and the project the proposal was billed to.
    const createGame = useCallback((selection: GeneratorSelection, surprise: boolean, proposed: boolean) =>
        startArcadeRun(
            buildGeneratorPrompt(generator, selection, { surprise: surprise && !proposed }),
            proposed ? proposalProjectRef.current ?? undefined : undefined,
            generatorPresetId(generator, selection),
        ),
    [startArcadeRun, generator]);
    // "Riprova": the failed run's own prompt (it carries the recipe and the player's idea).
    const retryRun = useCallback((run: BackgroundRunDto) => { void startArcadeRun(run.prompt); }, [startArcadeRun]);

    const sheetPrimary = useCallback(() => {
        if (!sheet || !inputGuardPassed(inputOpenedAt.current, Date.now())) return;
        if (sheet.mode === "shelf") void openGame(sheet.project);
        else if (sheet.mode === "gameover") restartGame();
        else resumeGame();
    }, [sheet, openGame, restartGame, resumeGame]);

    const sheetClose = useCallback(() => {
        if (!sheet) return;
        if (sheet.mode === "gameover") backToLibrary();
        else setSheet(null);
    }, [sheet, backToLibrary]);

    // One input handler for keyboard and gamepad, per view.
    const handleAction = useCallback((action: ArcadeAction) => {
        if (improve) {
            if (action === "start" || action === "b") improveRef.current?.handle(action);
            return;
        }
        if (sheet) {
            if (action === "a" || action === "start") sheetPrimary();
            if (action === "b" || action === "select") sheetClose();
            return;
        }
        if (view === "library") {
            libraryRef.current?.handle(action);
            return;
        }
        if (view === "controls") {
            if ((action === "b" || action === "select") && !remap) setView("library");
            return;
        }
        if (view === "play") {
            if (hung) {
                if (action === "a" || action === "start") restartGame();
                if (action === "b" || action === "select") backToLibrary();
                return;
            }
            if (pendingScore !== null) {
                const command = scoreEntryCommand(action, inputOpenedAt.current, Date.now());
                if (command === "left" || command === "previous") setInitialsSlot((s) => Math.max(0, s - 1));
                if (command === "right" || command === "next") setInitialsSlot((s) => Math.min(2, s + 1));
                if (command === "up") setInitials((current) => stepInitial(current, initialsSlot, 1));
                if (command === "down") setInitials((current) => stepInitial(current, initialsSlot, -1));
                if (command === "save") void submitScore();
                if (command === "skip") skipScore();
                return;
            }
            if (paused) {
                if (action === "up") setPauseFocus((f) => Math.max(0, f - 1));
                if (action === "down") setPauseFocus((f) => Math.min(pauseItems.length - 1, f + 1));
                if (action === "a" || action === "start") choosePause(pauseItems[pauseFocus]!);
                if (action === "b" || action === "select") resumeGame();
            }
        }
    }, [improve, sheet, sheetPrimary, sheetClose, view,
        remap, pendingScore, initialsSlot, submitScore, skipScore, paused, pauseFocus, pauseItems, choosePause, resumeGame, hung, restartGame, backToLibrary]);

    // Gamepad: in a running game, forward to the frame (SELECT opens the pause menu); everywhere else, drive the menus.
    const inGame = view === "play" && pendingScore === null && !sheet && !paused && !hung && !improve;
    useArcadeGamepad({
        enabled: !remap,
        onPress: (action) => {
            if (inGame) {
                if (action === "select") pauseGame(); else sendKey(action, true);
                return;
            }
            handleAction(action);
        },
        onRelease: (action) => { if (inGame) sendKey(action, false); },
    });

    // Keyboard on the shell page (inside a running game, the frame has the focus and the keys).
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            // A form field keeps its keys (the arrows of the "Linee guida" select choose an option).
            if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.tagName === "SELECT") {
                if (event.key === "Escape") target.blur();
                return;
            }
            // Held keys repeat: on the score screen only fresh presses count.
            if (view === "play" && pendingScore !== null && event.repeat) {
                event.preventDefault();
                return;
            }
            // Escape is SELECT here: it skips the score (B only goes back one letter).
            if (view === "play" && pendingScore !== null && event.key === "Escape") {
                event.preventDefault();
                if (scoreEntryCommand("select", inputOpenedAt.current, Date.now()) === "skip") skipScore();
                return;
            }
            // Backspace edits the initials; it must not skip the score.
            if (view === "play" && pendingScore !== null && event.key === "Backspace") {
                event.preventDefault();
                setInitialsSlot((s) => Math.max(0, s - 1));
                return;
            }
            if (view === "play" && pendingScore !== null && /^[a-z0-9]$/i.test(event.key)) {
                event.preventDefault();
                const next = typeInitial(initials, initialsSlot, event.key);
                setInitials(next.initials);
                setInitialsSlot(next.slot);
                return;
            }
            const action = KEY_TO_ACTION[event.code];
            // In a running game the frame should have the keys; when it lost the focus (a click on
            // the shell's banners or buttons, or a game that cancels pointer events so a click never
            // focuses it) the key reaches this page: hand it to the game and give the frame the focus back.
            if (inGame) {
                const code = forwardedGameKey(event.code, action);
                if (!code) return;
                event.preventDefault();
                if (!event.repeat) postToGame({ type: "key", code, down: true });
                frameRef.current?.focus();
                return;
            }
            if (!action) return;
            event.preventDefault();
            handleAction(action);
        };
        const onKeyUp = (event: KeyboardEvent) => {
            if (!inGame) return;
            const code = forwardedGameKey(event.code, KEY_TO_ACTION[event.code]);
            if (code) postToGame({ type: "key", code, down: false });
        };
        window.addEventListener("keydown", onKey);
        window.addEventListener("keyup", onKeyUp);
        return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKeyUp); };
    }, [view, pendingScore, initials, initialsSlot, inGame, handleAction, postToGame]);

    // Remapping: poll the chosen pad directly, one action at a time. Each step first waits until
    // the pad is at rest, so the button that confirmed the previous step is not read again.
    useEffect(() => {
        if (!remap) return;
        const padAt = () => connectedPads().find((pad) => pad.index === remap.padIndex) ?? null;
        const start = padAt();
        if (!start) { setRemap(null); return; }
        const rest = { buttons: start.buttons.map(() => ({ pressed: false, value: 0 })), axes: start.axes.map((value) => (Math.abs(value) > 0.5 ? value : 0)) };
        let frame = 0;
        let waitRelease = true;
        const tick = () => {
            const pad = padAt();
            if (!pad) { setRemap(null); return; }
            const state = { buttons: pad.buttons.map((b) => ({ pressed: b.pressed, value: b.value })), axes: [...pad.axes] };
            const binding = detectBinding(state, rest);
            if (waitRelease) {
                if (!binding) waitRelease = false;
            } else if (binding) {
                const action = ARCADE_ACTIONS[remap.step]!;
                const bindings = { ...remap.bindings, [action]: [binding] };
                if (remap.step + 1 >= ARCADE_ACTIONS.length) {
                    saveBindings(pad.id, bindings);
                    window.dispatchEvent(new Event("andy-arcade-bindings-changed"));
                    setRemap(null);
                    setPads(connectedPads());
                } else {
                    setRemap({ ...remap, step: remap.step + 1, bindings });
                }
                return;
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [remap]);

    useEffect(() => {
        if (view !== "controls") return;
        const refresh = () => setPads(connectedPads());
        window.addEventListener("gamepadconnected", refresh);
        window.addEventListener("gamepaddisconnected", refresh);
        const timer = window.setInterval(refresh, 1500);
        return () => {
            window.removeEventListener("gamepadconnected", refresh);
            window.removeEventListener("gamepaddisconnected", refresh);
            window.clearInterval(timer);
        };
    }, [view]);

    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 5000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    useEffect(() => {
        if (!ready) return;
        const timer = window.setTimeout(() => setReady(null), 15000);
        return () => window.clearTimeout(timer);
    }, [ready]);

    // Leaving the page (browser back) must not leave the device in fullscreen.
    useEffect(() => () => { void leaveFullscreen(); }, []);

    // The phone's back button (or the browser's) goes back to the shelf from a game or a menu,
    // instead of leaving the Arcade: one history entry stands for "away from the shelf".
    const awayEntry = useRef(false);
    const goBackRef = useRef<() => void>(() => undefined);
    goBackRef.current = () => { if (view === "play") backToLibrary(); else { setSheet(null); setView("library"); } };
    useEffect(() => {
        if (view !== "library" && !awayEntry.current) {
            window.history.pushState({ andyArcade: "away" }, "");
            awayEntry.current = true;
        } else if (view === "library" && awayEntry.current) {
            awayEntry.current = false;
            window.history.back(); // consume our own entry; the popstate below ignores it
        }
    }, [view]);
    useEffect(() => {
        const onPop = () => {
            if (!awayEntry.current) return;
            awayEntry.current = false;
            goBackRef.current();
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);

    const readyProject = ready ? projects.find((project) => project.id === ready.projectId) : undefined;
    const needsRotation = view === "play" && touch && portrait && gameConfig?.orientation === "landscape" && !rotateDismissed && !paused && pendingScore === null && !sheet;
    const backButton = (
        <button type="button" onClick={() => setView("library")}
            className="mb-4 flex min-h-11 items-center gap-2 rounded-xl border-2 border-solid border-slate-600 bg-transparent px-4 text-base text-slate-200 active:scale-95">
            ◀ {t("arcade.library")}
        </button>
    );

    return (
        <div role="main" className="min-h-[100dvh] w-full overflow-x-hidden bg-[#07071a] bg-[radial-gradient(ellipse_at_top,rgba(76,29,149,0.35),transparent_60%)] font-mono text-slate-100 selection:bg-yellow-300 selection:text-black">
            {view === "controls" ? (
                <header className="flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-8 sm:pt-6">
                    <h1 className="text-xl font-black tracking-widest text-yellow-300 drop-shadow-[0_0_12px_rgba(253,224,71,0.5)] sm:text-3xl">
                        🐱 ANDY ARCADE
                    </h1>
                    <div className="flex items-center gap-3">
                        <p className="hidden text-sm text-slate-400 lg:block">{t("arcade.hint")}</p>
                        <button type="button" onClick={leaveArcade} aria-label={t("arcade.dashboard")}
                            className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-solid border-slate-600 bg-transparent text-xl text-slate-200 active:scale-95">⌂</button>
                    </div>
                </header>
            ) : null}

            {notice ? (
                <div className="fixed left-1/2 top-[max(1rem,env(safe-area-inset-top))] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-xl border-2 border-solid border-yellow-300 bg-black/90 px-4 py-3 text-center text-base sm:text-lg">{notice}</div>
            ) : null}

            {ready ? (
                <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-center gap-3 rounded-2xl border-2 border-solid border-cyan-400 bg-black/90 px-4 py-3 shadow-[0_0_30px_rgba(34,211,238,0.35)]">
                    <span className="flex-1 text-sm sm:text-base">✨ {t("arcade.gameReady", { name: ready.name })}</span>
                    {readyProject && view !== "play" ? (
                        <button type="button" onClick={() => { setReady(null); void openGame(readyProject); }}
                            className="min-h-10 rounded-lg border-0 bg-cyan-400 px-3 text-sm font-bold text-black">{t("arcade.playNow")}</button>
                    ) : null}
                    <button type="button" onClick={() => setReady(null)} aria-label={t("arcade.close")} className="h-10 w-10 rounded-lg border-0 bg-slate-800 text-slate-200">✕</button>
                </div>
            ) : null}

            {improved ? (
                <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-center gap-3 rounded-2xl border-2 border-solid border-pink-400 bg-black/90 px-4 py-3 shadow-[0_0_30px_rgba(244,114,182,0.35)]">
                    <span className="flex-1 text-sm sm:text-base">✨ {t("arcade.improve.ready", { name: improved.name })}</span>
                    {view !== "play" && projects.some((project) => project.id === improved.projectId) ? (
                        <button type="button" onClick={() => { const target = projects.find((project) => project.id === improved.projectId); setImproved(null); if (target) void openGame(target); }}
                            className="min-h-10 rounded-lg border-0 bg-pink-400 px-3 text-sm font-bold text-black">{t("arcade.playNow")}</button>
                    ) : null}
                    <button type="button" onClick={() => setImproved(null)} aria-label={t("arcade.close")} className="h-10 w-10 rounded-lg border-0 bg-slate-800 text-slate-200">✕</button>
                </div>
            ) : null}

            {improve && token ? (
                <ArcadeImproveSheet
                    ref={improveRef}
                    token={token}
                    projectId={improve.project.id}
                    gameName={improve.project.name}
                    lang={lang}
                    issues={improve.issues}
                    hung={improve.hung}
                    onClose={() => setImprove(null)}
                    onSent={(runId) => {
                        improvingRuns.current.set(runId, improve.project.id);
                        setImproving((current) => new Set(current).add(improve.project.id));
                        setNotice(t("arcade.improve.started", { name: improve.project.name }));
                        setImprove(null);
                    }}
                />
            ) : null}

            {view === "library" ? (
                <ArcadeLibrary
                    ref={libraryRef}
                    token={token}
                    games={shelfGames(projects, forging)}
                    recentGames={recentGames}
                    best={best}
                    writing={forging}
                    failed={failedRecently}
                    loading={loading}
                    error={error}
                    lang={lang}
                    generator={generator}
                    createLabel={arcadeKiosk?.createLabel || undefined}
                    features={{ create: offers("create"), surprise: offers("surprise"), leaderboards: offers("leaderboards"), controls: offers("controls") }}
                    modelOptions={modelOptions}
                    modelIndex={modelIndex}
                    onTurnModel={turnModel}
                    guideOptions={guideProjects ?? []}
                    guideId={guideId}
                    onGuideChange={chooseGuide}
                    creating={creating}
                    onPlay={(project) => void openGame(project)}
                    onBoard={(project) => void showBoard(project, "shelf")}
                    onControls={() => { setPads(connectedPads()); setView("controls"); }}
                    onExit={leaveArcade}
                    onCreate={createGame}
                    improving={improving}
                    onImprove={offers("improve") ? (project) => setImprove({ project, ...(lastSession.current.get(project.id) ?? { issues: [], hung: false }) }) : undefined}
                    onPropose={proposeGame}
                    onRetry={retryRun}
                />
            ) : null}

            {view === "controls" ? (
                <section className="mx-auto max-w-3xl px-4 pb-[max(3rem,env(safe-area-inset-bottom))] pt-4 sm:px-8 sm:pt-8">
                    {backButton}
                    <h2 className="mb-4 text-xl font-bold text-cyan-300 sm:text-2xl">{t("arcade.controlsTitle")}</h2>
                    {touch ? <p className="mb-4 rounded-xl border-2 border-solid border-cyan-700 bg-cyan-950/40 p-3 text-sm text-cyan-100 sm:text-base">📱 {t("arcade.touchControlsNote")}</p> : null}
                    <div className="mb-6 overflow-x-auto">
                        <table className="w-full min-w-[22rem] border-collapse text-left text-base sm:text-lg">
                            <thead className="text-slate-400"><tr><th className="py-1">{t("arcade.action")}</th><th>{t("arcade.keyboard")}</th><th>{t("arcade.gamepad")}</th></tr></thead>
                            <tbody>
                                {ARCADE_ACTIONS.map((action) => (
                                    <tr key={action} className="border-0 border-t border-solid border-slate-800">
                                        <td className="py-1 font-bold uppercase">{action}</td>
                                        <td>{KEYBOARD_LABEL[action]}</td>
                                        <td>{DEFAULT_BINDINGS[action].map(describeBinding).join(" · ")}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {!pads.length ? <p className="text-slate-400">{t("arcade.noPads")}</p> : null}
                    {pads.map((pad) => {
                        const bindings = loadBindings(pad.id);
                        const custom = bindings !== DEFAULT_BINDINGS;
                        return (
                            <div key={pad.index} className="mb-4 rounded-xl border-2 border-solid border-slate-700 p-4">
                                <p className="mb-2 truncate text-cyan-300">🎮 {pad.id} {pad.mapping === "standard" ? "" : `· ${t("arcade.nonStandard")}`}</p>
                                {remap?.padIndex === pad.index ? (
                                    <p className="text-2xl font-bold text-yellow-300">
                                        {t("arcade.pressFor")} <span className="uppercase">{ARCADE_ACTIONS[remap.step]}</span> ({remap.step + 1}/{ARCADE_ACTIONS.length})
                                    </p>
                                ) : (
                                    <div className="flex gap-3">
                                        <button type="button" className="min-h-11 rounded-lg border-2 border-solid border-yellow-300 bg-transparent px-4 text-slate-100" onClick={() => setRemap({ padIndex: pad.index, step: 0, bindings: { ...DEFAULT_BINDINGS } })}>
                                            {t("arcade.remap")}
                                        </button>
                                        {custom ? (
                                            <button type="button" className="min-h-11 rounded-lg border-2 border-solid border-slate-500 bg-transparent px-4 text-slate-100" onClick={() => { saveBindings(pad.id, null); window.dispatchEvent(new Event("andy-arcade-bindings-changed")); setPads(connectedPads()); }}>
                                                {t("arcade.resetMapping")}
                                            </button>
                                        ) : null}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    <p className="mt-4 text-sm text-slate-400">{t("arcade.controlsHint")}</p>
                </section>
            ) : null}

            {view === "play" && game ? (
                <section className="fixed inset-0 h-[100dvh] overflow-hidden overscroll-none bg-black">
                    {gameDoc ? (
                        <iframe
                            key={gameKey}
                            ref={frameRef}
                            title={game.name}
                            srcDoc={gameDoc}
                            sandbox="allow-scripts allow-pointer-lock"
                            allow="autoplay; fullscreen; gamepad"
                            className="h-full w-full border-0"
                            onLoad={() => frameRef.current?.focus()}
                        />
                    ) : (
                        <p className="flex h-full items-center justify-center text-2xl">{t("arcade.loading")}</p>
                    )}
                    {!paused && pendingScore === null && !sheet ? (
                        <button type="button" onClick={pauseGame} aria-label={t("arcade.paused")}
                            className="absolute left-[max(0.5rem,env(safe-area-inset-left))] top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex h-11 w-11 items-center justify-center rounded-full border-2 border-solid border-white/30 bg-black/45 text-lg text-white opacity-70 backdrop-blur active:scale-90 [@media(hover:hover)]:opacity-30 [@media(hover:hover)]:hover:opacity-100">
                            ⏸
                        </button>
                    ) : null}
                    {!hung && pendingScore === null && !sheet ? (
                        <button type="button" onClick={backToLibrary} aria-label={t("arcade.exitGame")} title={t("arcade.exitGame")}
                            className="absolute left-[calc(max(0.5rem,env(safe-area-inset-left))+3.25rem)] top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex h-11 w-11 items-center justify-center rounded-full border-2 border-solid border-white/30 bg-black/45 text-lg text-white opacity-70 backdrop-blur active:scale-90 [@media(hover:hover)]:opacity-30 [@media(hover:hover)]:hover:opacity-100">
                            ✕
                        </button>
                    ) : null}
                    {gameErrors.length > 0 && !hung ? (
                        <div className="absolute right-[max(0.5rem,env(safe-area-inset-right))] top-[max(0.5rem,env(safe-area-inset-top))] z-10 max-w-[min(28rem,80vw)] text-right">
                            <button type="button" onClick={() => setErrorsOpen((open) => !open)} aria-expanded={errorsOpen}
                                className="rounded-full border-2 border-solid border-amber-400/60 bg-black/60 px-3 py-1 text-sm font-bold text-amber-300">
                                ⚠ {t("arcade.gameErrors", { count: gameErrors.length })}
                            </button>
                            {errorsOpen ? (
                                <ul className="mt-2 max-h-[50vh] space-y-1 overflow-y-auto rounded-lg bg-black/85 p-3 text-left text-xs text-amber-100">
                                    {gameErrors.map((error, index) => (
                                        <li key={index} className="break-words">
                                            {error.kind === "blocked" ? "⛔ " : "✖ "}{error.message}{error.line ? ` (${t("arcade.errorLine", { line: error.line })})` : ""}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </div>
                    ) : null}
                    {hung ? (
                        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black/90 px-8 text-center">
                            <p className="text-3xl font-black text-yellow-300">{t("arcade.hungTitle")}</p>
                            <p className="max-w-md text-slate-300">{t("arcade.hungBody")}</p>
                            <div className="flex flex-wrap justify-center gap-3">
                                <button type="button" onClick={restartGame} className="min-h-12 rounded-xl border-4 border-solid border-yellow-300 bg-yellow-300 px-5 text-lg font-bold text-black">{t("arcade.hungRestart")}</button>
                                <button type="button" onClick={backToLibrary} className="min-h-12 rounded-xl border-4 border-solid border-slate-500 bg-transparent px-5 text-lg text-slate-100">{t("arcade.exitGame")}</button>
                                <button type="button" onClick={() => { lastAliveAt.current = Date.now(); setHung(false); frameRef.current?.focus(); }}
                                    className="min-h-12 rounded-xl border-2 border-solid border-slate-700 bg-transparent px-5 text-slate-300">{t("arcade.hungWait")}</button>
                            </div>
                            <p className="text-sm text-slate-500">{t("arcade.hungControls")}</p>
                        </div>
                    ) : null}

                    {needsRotation ? (
                        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-black/90 px-8 text-center">
                            <p className="animate-pulse text-6xl">📱↻</p>
                            <p className="text-xl font-bold text-yellow-300">{t("arcade.rotate")}</p>
                            <button type="button" onClick={() => setRotateDismissed(true)}
                                className="min-h-11 rounded-xl border-2 border-solid border-slate-500 bg-transparent px-5 text-slate-200">{t("arcade.playAnyway")}</button>
                        </div>
                    ) : null}

                    {paused && !sheet ? (
                        <ArcadePauseMenu title={game.name} focus={pauseFocus} onChoose={choosePause} items={pauseItems}
                            hint={touch ? undefined : t("arcade.pauseHint")} />
                    ) : null}

                    {pendingScore !== null ? (
                        <ArcadeInitialsEntry
                            score={pendingScore}
                            initials={initials}
                            slot={initialsSlot}
                            recentPlayers={recentPlayers}
                            touch={touch}
                            saving={saving}
                            onChange={(next, slot) => { setInitials(next); setInitialsSlot(slot); }}
                            onSave={(name) => void submitScore(name)}
                            onSkip={skipScore}
                        />
                    ) : null}
                </section>
            ) : null}

            {sheet ? (
                <div className="fixed inset-0 z-40">
                    <ArcadeLeaderboardSheet
                        title={sheet.project.name}
                        entries={sheet.entries}
                        highlightId={sheet.highlightId}
                        rank={sheet.rank}
                        playLabel={sheet.mode === "shelf" ? `▶ ${t("arcade.play")}` : sheet.mode === "gameover" ? `↻ ${t("arcade.playAgain")}` : `▶ ${t("arcade.pause.resume")}`}
                        closeLabel={sheet.mode === "gameover" ? t("arcade.library") : undefined}
                        backdropCloses={sheet.mode !== "gameover"}
                        onPlay={sheetPrimary}
                        onClose={sheetClose}
                    />
                </div>
            ) : null}
        </div>
    );
}
