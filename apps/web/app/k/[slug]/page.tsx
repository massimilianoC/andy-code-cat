"use client";

/**
 * A kiosk (docs/specs/KIOSK_MODE.md): the owner's published items on a shelf anyone can open at
 * /k/{slug}, without an account. It is the Arcade shell in a guest mode: the same pause menu,
 * initials entry, leaderboard sheet and gamepad handling, but each item plays its PUBLISHED page
 * (never a draft) in a frame on the published sites' origin, and scores go to the public kiosk
 * score route, which stores them on the owner's board.
 *
 * A signed-in owner or editor also sees the editor bar ("Nuovo gioco"); a guest never does.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
    ARCADE_HANG_AFTER_MS, BACKGROUND_RUN_TERMINAL_STATUSES,
    type KioskPublicDto, type KioskPublicItemDto, type KioskViewerDto, type LeaderboardEntryDto,
} from "@andy-code-cat/contracts";
import { getToken } from "@/lib/token-store";
import {
    getKioskLeaderboard, getKioskViewer, getPublicKiosk, resolveKioskItemUrl, startKioskRun, submitKioskScore,
} from "@/lib/api/kiosks";
import { ApiError } from "@/lib/api/call";
import { parseArcadeGameMessage } from "@/lib/arcade/arcadeRuntime";
import { ACTION_KEY, forwardedGameKey, useArcadeGamepad, type ArcadeAction } from "@/lib/arcade/gamepad";
import { inputGuardPassed, scoreEntryCommand } from "@/lib/arcade/scoreEntry";
import { normaliseInitials, readRecentPlayers, rememberPlayer, stepInitial, typeInitial } from "@/lib/arcade/shelf";
import {
    KIOSK_FRAME_ALLOW, acceptsFrameMessage, expectedMessageOrigin, kioskFrameSandbox, kioskThemeVars, moveShelfFocus, postTarget, shellMessage,
} from "@/lib/kiosk/kioskFrame";
import { ArcadeInitialsEntry } from "@/components/arcade/ArcadeInitialsEntry";
import { ArcadeLeaderboardSheet, ArcadePauseMenu, type PauseItem } from "@/components/arcade/ArcadeSheets";
import { KIOSK_SHELF_COLUMNS, KioskShelf } from "@/components/kiosk/KioskShelf";
import { KioskEditorBar } from "@/components/kiosk/KioskEditorBar";

type Sheet = { item: KioskPublicItemDto; entries: LeaderboardEntryDto[] | null; highlightId?: string; rank?: number; mode: "gameover" | "pause" };

const KEY_TO_ACTION: Record<string, ArcadeAction> = {
    ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
    Enter: "start", Space: "a", Escape: "b", Backspace: "b",
};
/** The shelf refreshes on its own: items appear when the owner (or an editor's run) publishes them. */
const SHELF_REFRESH_MS = 60_000;
const RUNS_REFRESH_MS = 10_000;

function guestPauseItems(item: KioskPublicItemDto | null): PauseItem[] {
    return item?.leaderboard ? ["resume", "restart", "leaderboard", "fullscreen", "shelf"] : ["resume", "restart", "fullscreen", "shelf"];
}

async function enterFullscreen() {
    try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch { /* browsers without fullscreen: the page stays as it is */ }
}

async function leaveFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* already gone */ }
}

function errorText(error: unknown): string {
    if (error instanceof ApiError) return error.userMessage ?? error.message;
    return error instanceof Error ? error.message : String(error);
}

export default function KioskPage() {
    const { t } = useTranslation();
    const params = useParams<{ slug: string }>();
    const slug = String(params?.slug ?? "");
    const rootRef = useRef<HTMLDivElement>(null);
    const frameRef = useRef<HTMLIFrameElement>(null);

    const [kiosk, setKiosk] = useState<KioskPublicDto | null>(null);
    const [loadState, setLoadState] = useState<"loading" | "ready" | "notFound" | "error">("loading");
    const [focus, setFocus] = useState(0);
    const [pageOrigin, setPageOrigin] = useState("");
    const [touch, setTouch] = useState(false);

    const [item, setItem] = useState<KioskPublicItemDto | null>(null);
    const [frameKey, setFrameKey] = useState(0);
    const [paused, setPaused] = useState(false);
    const [pauseFocus, setPauseFocus] = useState(0);
    const [pendingScore, setPendingScore] = useState<number | null>(null);
    const [initials, setInitials] = useState("AAA");
    const [initialsSlot, setInitialsSlot] = useState(0);
    const [recentPlayers, setRecentPlayers] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const [hung, setHung] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const inputOpenedAt = useRef(0);
    const sdkVersion = useRef(0);
    const lastAliveAt = useRef(0);

    const [token, setToken] = useState<string | null>(null);
    const [viewer, setViewer] = useState<KioskViewerDto | null>(null);
    const [creating, setCreating] = useState(false);
    const [runError, setRunError] = useState<string | null>(null);

    useEffect(() => {
        setPageOrigin(window.location.origin);
        setTouch(window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);
        setRecentPlayers(readRecentPlayers());
        setToken(getToken());
    }, []);

    const loadKiosk = useCallback(async () => {
        try {
            const { kiosk: next } = await getPublicKiosk(slug);
            setKiosk(next);
            setLoadState("ready");
        } catch (error) {
            setLoadState(error instanceof ApiError && error.status === 404 ? "notFound" : "error");
        }
    }, [slug]);

    useEffect(() => { void loadKiosk(); }, [loadKiosk]);
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 4_000);
        return () => window.clearTimeout(timer);
    }, [notice]);
    useEffect(() => {
        if (item) return;
        const timer = window.setInterval(() => void loadKiosk(), SHELF_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [item, loadKiosk]);

    // The owner's colours on the page root, as custom properties (no inline style attribute).
    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        for (const [name, value] of Object.entries(kioskThemeVars(kiosk?.theme.colors ?? []))) root.style.setProperty(name, value);
    }, [kiosk]);

    // ── Editors and owner: role, monthly count, runs ─────────────────────────────────────────
    const loadViewer = useCallback(async () => {
        if (!token) return;
        try {
            setViewer((await getKioskViewer(token, slug)).viewer);
        } catch {
            setViewer(null); // a session that expired: the page stays a guest page
        }
    }, [token, slug]);

    useEffect(() => { void loadViewer(); }, [loadViewer]);
    const runsInFlight = (viewer?.runs ?? []).some((run) => !(BACKGROUND_RUN_TERMINAL_STATUSES as readonly string[]).includes(run.status));
    useEffect(() => {
        if (!runsInFlight) return;
        const timer = window.setInterval(() => { void loadViewer(); void loadKiosk(); }, RUNS_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [runsInFlight, loadViewer, loadKiosk]);

    const createItem = useCallback(async (prompt: string) => {
        if (!token) return;
        setCreating(true);
        setRunError(null);
        try {
            await startKioskRun(token, slug, { prompt });
            await loadViewer();
        } catch (error) {
            setRunError(errorText(error));
        } finally {
            setCreating(false);
        }
    }, [token, slug, loadViewer]);

    // ── Play ─────────────────────────────────────────────────────────────────────────────────
    const frameUrl = useMemo(() => (item ? resolveKioskItemUrl(item.publicUrl) : null), [item]);
    const expectedOrigin = useMemo(() => (frameUrl && pageOrigin ? expectedMessageOrigin(frameUrl, pageOrigin) : null), [frameUrl, pageOrigin]);
    const target = useMemo(() => (frameUrl && pageOrigin ? postTarget(frameUrl, pageOrigin) : null), [frameUrl, pageOrigin]);

    const postToGame = useCallback((message: Record<string, unknown>) => {
        if (target) frameRef.current?.contentWindow?.postMessage(shellMessage(message), target);
    }, [target]);

    const openItem = useCallback((next: KioskPublicItemDto) => {
        if (touch) void enterFullscreen();
        setItem(next);
        setPaused(false);
        setPendingScore(null);
        setSheet(null);
        setHung(false);
        sdkVersion.current = 0;
        lastAliveAt.current = Date.now();
        setFrameKey((key) => key + 1);
    }, [touch]);

    const backToShelf = useCallback(() => {
        void leaveFullscreen();
        setItem(null);
        setPaused(false);
        setPendingScore(null);
        setSheet(null);
        setHung(false);
        void loadKiosk();
    }, [loadKiosk]);

    const restart = useCallback(() => {
        setPaused(false);
        setPendingScore(null);
        setSheet(null);
        setHung(false);
        sdkVersion.current = 0;
        lastAliveAt.current = Date.now();
        setFrameKey((key) => key + 1);
    }, []);

    const showBoard = useCallback(async (board: KioskPublicItemDto, mode: Sheet["mode"], extra?: Partial<Sheet>) => {
        inputOpenedAt.current = Date.now();
        setSheet({ item: board, entries: extra?.entries ?? null, highlightId: extra?.highlightId, rank: extra?.rank, mode });
        if (extra?.entries) return;
        try {
            const { entries } = await getKioskLeaderboard(slug, board.projectId);
            setSheet((current) => (current?.item.projectId === board.projectId ? { ...current, entries } : current));
        } catch {
            setSheet((current) => (current?.item.projectId === board.projectId ? { ...current, entries: [] } : current));
        }
    }, [slug]);

    const pause = useCallback(() => {
        if (paused) return;
        postToGame({ type: "pause" });
        setPaused(true);
        setPauseFocus(0);
        frameRef.current?.blur();
        window.focus();
    }, [paused, postToGame]);

    const resume = useCallback(() => {
        setPaused(false);
        setSheet(null);
        postToGame({ type: "resume" });
        frameRef.current?.focus();
    }, [postToGame]);

    const pauseItems = guestPauseItems(item);
    const choosePause = useCallback((choice: PauseItem) => {
        if (choice === "resume") resume();
        if (choice === "restart") restart();
        if (choice === "leaderboard" && item) void showBoard(item, "pause");
        if (choice === "fullscreen") void (document.fullscreenElement ? leaveFullscreen() : enterFullscreen());
        if (choice === "shelf") backToShelf();
    }, [resume, restart, item, showBoard, backToShelf]);

    const submitScore = useCallback(async (name?: string) => {
        if (!item || pendingScore === null || saving) return;
        const player = normaliseInitials(name ?? initials);
        setRecentPlayers(rememberPlayer(player));
        setInitials(player);
        setSaving(true);
        try {
            const result = await submitKioskScore(slug, item.projectId, { player, score: pendingScore });
            void showBoard(item, "gameover", { entries: result.top, highlightId: result.entry.id, rank: result.rank });
        } catch (error) {
            setNotice(errorText(error));
            void showBoard(item, "gameover");
        } finally {
            setSaving(false);
            setPendingScore(null);
        }
    }, [item, pendingScore, saving, initials, slug, showBoard]);

    const skipScore = useCallback(() => {
        setPendingScore(null);
        if (item?.leaderboard) void showBoard(item, "gameover");
    }, [item, showBoard]);

    // A game that stopped saying it is alive (SDK v4+) is offered to be restarted or left.
    useEffect(() => {
        if (!item) return;
        const timer = window.setInterval(() => {
            if (sdkVersion.current < 4 || document.visibilityState !== "visible") return;
            if (Date.now() - lastAliveAt.current > ARCADE_HANG_AFTER_MS) setHung(true);
        }, 1_000);
        return () => window.clearInterval(timer);
    }, [item, frameKey]);

    // Messages from the game: only from our frame, only from the published page's origin, well-formed.
    useEffect(() => {
        const onMessage = (event: MessageEvent) => {
            const frame = frameRef.current;
            if (!frame || !acceptsFrameMessage(event, frame.contentWindow, expectedOrigin)) return;
            const message = parseArcadeGameMessage(event.data);
            if (!message) return;
            if (message.type === "ready") {
                frame.focus();
                sdkVersion.current = message.version;
                lastAliveAt.current = Date.now();
            }
            if (message.type === "alive") {
                lastAliveAt.current = Date.now();
                setHung(false);
            }
            if (message.type === "exit") backToShelf();
            if (message.type === "menu") pause();
            if (message.type === "haptic") navigator.vibrate?.(message.ms);
            // A guest has no saves: the game is told at once and plays without them.
            if (message.type === "save" || message.type === "load" || message.type === "remove") {
                postToGame({ type: "saveResult", id: message.id, ok: false, code: "STATE_UNAVAILABLE" });
            }
            if (message.type === "score" && item?.leaderboard && pendingScore === null && !sheet) {
                setPaused(false);
                inputOpenedAt.current = Date.now();
                setPendingScore(message.score);
                setInitialsSlot(0);
                frame.blur();
                window.focus();
            }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [expectedOrigin, backToShelf, pause, postToGame, item, pendingScore, sheet]);

    const sheetPrimary = useCallback(() => {
        if (!sheet || !inputGuardPassed(inputOpenedAt.current, Date.now())) return;
        if (sheet.mode === "gameover") restart();
        else resume();
    }, [sheet, restart, resume]);

    const sheetClose = useCallback(() => {
        if (!sheet) return;
        if (sheet.mode === "gameover") backToShelf();
        else setSheet(null);
    }, [sheet, backToShelf]);

    const items = kiosk?.items ?? [];
    const handleAction = useCallback((action: ArcadeAction) => {
        if (sheet) {
            if (action === "a" || action === "start") sheetPrimary();
            if (action === "b" || action === "select") sheetClose();
            return;
        }
        if (!item) {
            if (action === "up" || action === "down" || action === "left" || action === "right") setFocus((f) => moveShelfFocus(f, action, items.length, KIOSK_SHELF_COLUMNS));
            if ((action === "a" || action === "start") && items[focus]) openItem(items[focus]!);
            return;
        }
        if (hung) {
            if (action === "a" || action === "start") restart();
            if (action === "b" || action === "select") backToShelf();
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
            if (action === "b" || action === "select") resume();
        }
    }, [sheet, sheetPrimary, sheetClose, item, items, focus, openItem, hung, restart, backToShelf, pendingScore, initialsSlot, submitScore, skipScore,
        paused, pauseItems, pauseFocus, choosePause, resume]);

    const inGame = Boolean(item) && pendingScore === null && !sheet && !paused && !hung;
    useArcadeGamepad({
        onPress: (action) => {
            if (inGame) {
                if (action === "select") pause();
                else {
                    const code = ACTION_KEY[action];
                    if (code) postToGame({ type: "key", code, down: true });
                }
                return;
            }
            handleAction(action);
        },
        onRelease: (action) => {
            const code = ACTION_KEY[action];
            if (inGame && code) postToGame({ type: "key", code, down: false });
        },
    });

    // Keyboard on the page (in a running game the frame has the focus and the keys).
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const targetEl = event.target as HTMLElement | null;
            if (targetEl?.tagName === "INPUT" || targetEl?.tagName === "TEXTAREA") return;
            if (pendingScore !== null) {
                if (event.repeat) { event.preventDefault(); return; }
                if (event.key === "Backspace") { event.preventDefault(); setInitialsSlot((s) => Math.max(0, s - 1)); return; }
                if (event.key === "Escape") { event.preventDefault(); if (scoreEntryCommand("select", inputOpenedAt.current, Date.now()) === "skip") skipScore(); return; }
                if (/^[a-z0-9]$/i.test(event.key)) {
                    event.preventDefault();
                    const next = typeInitial(initials, initialsSlot, event.key);
                    setInitials(next.initials);
                    setInitialsSlot(next.slot);
                    return;
                }
            }
            const action = KEY_TO_ACTION[event.code];
            if (inGame) {
                // The frame lost the focus (a click on the shell): hand the key over and give it back.
                if (event.key === "Escape") { event.preventDefault(); pause(); return; }
                const code = forwardedGameKey(event.code, action);
                if (!code) return;
                event.preventDefault();
                if (!event.repeat) postToGame({ type: "key", code, down: true });
                frameRef.current?.focus();
                return;
            }
            // On the shelf, Tab and Enter work as on any page; arrows move the focus between cards.
            if (!item && !sheet && (event.key === "Enter" || event.key === " ")) return;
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
    }, [pendingScore, initials, initialsSlot, skipScore, inGame, pause, postToGame, item, sheet, handleAction]);

    // ── Render ───────────────────────────────────────────────────────────────────────────────
    const canCreate = viewer?.role === "owner" || viewer?.role === "editor";

    return (
        <div ref={rootRef} className="min-h-[100dvh] bg-background text-foreground [--kiosk-accent:theme(colors.primary.DEFAULT)]">
            {!item ? (
                <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-10">
                    {loadState === "loading" ? <p className="text-body text-muted-strong">{t("kiosk.loading")}</p> : null}
                    {loadState === "notFound" ? (
                        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 text-center">
                            <p className="text-hero font-bold">{t("kiosk.notFoundTitle")}</p>
                            <p className="text-body text-muted-strong">{t("kiosk.notFoundBody")}</p>
                        </div>
                    ) : null}
                    {loadState === "error" ? <p className="text-body text-destructive" role="alert">{t("kiosk.loadError")}</p> : null}
                    {kiosk ? (
                        <>
                            <header className="flex flex-col gap-1">
                                <h1 className="text-hero font-black text-[color:var(--kiosk-accent)]">{kiosk.title}</h1>
                                <p className="text-body text-muted-strong">{touch ? t("kiosk.hintTouch") : t("kiosk.hintKeys")}</p>
                            </header>
                            {canCreate && viewer ? <KioskEditorBar viewer={viewer} busy={creating} error={runError} onCreate={(prompt) => void createItem(prompt)} /> : null}
                            <KioskShelf items={kiosk.items} focus={focus} onFocus={setFocus} onOpen={openItem} />
                        </>
                    ) : null}
                </main>
            ) : (
                <section className="fixed inset-0 h-[100dvh] overflow-hidden overscroll-none bg-black">
                    {frameUrl && pageOrigin ? (
                        <iframe
                            key={frameKey}
                            ref={frameRef}
                            title={item.title}
                            src={frameUrl}
                            sandbox={kioskFrameSandbox(frameUrl, pageOrigin)}
                            allow={KIOSK_FRAME_ALLOW}
                            referrerPolicy="no-referrer"
                            className="h-full w-full border-0"
                            onLoad={() => frameRef.current?.focus()}
                        />
                    ) : null}
                    {!paused && pendingScore === null && !sheet && !hung ? (
                        <div className="absolute left-2 top-2 z-10 flex gap-2">
                            <KioskRoundButton label={t("arcade.paused")} onClick={pause}>⏸</KioskRoundButton>
                            <KioskRoundButton label={t("arcade.exitGame")} onClick={backToShelf}>✕</KioskRoundButton>
                        </div>
                    ) : null}
                    {notice ? (
                        <p className="absolute bottom-3 left-1/2 z-40 -translate-x-1/2 rounded-md bg-surface px-3 py-2 text-label text-foreground" role="status"
                        >{notice}</p>
                    ) : null}
                    {hung ? (
                        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black/90 px-8 text-center">
                            <p className="text-hero font-black text-warning">{t("arcade.hungTitle")}</p>
                            <p className="max-w-md text-body text-muted-strong">{t("arcade.hungBody")}</p>
                            <div className="flex flex-wrap justify-center gap-3">
                                <KioskWideButton primary onClick={restart}>{t("arcade.hungRestart")}</KioskWideButton>
                                <KioskWideButton onClick={backToShelf}>{t("arcade.exitGame")}</KioskWideButton>
                            </div>
                        </div>
                    ) : null}
                    {paused && !sheet ? (
                        <ArcadePauseMenu title={item.title} focus={pauseFocus} onChoose={choosePause} items={pauseItems}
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
            )}

            {sheet ? (
                <div className="fixed inset-0 z-40">
                    <ArcadeLeaderboardSheet
                        title={sheet.item.title}
                        entries={sheet.entries}
                        highlightId={sheet.highlightId}
                        rank={sheet.rank}
                        playLabel={sheet.mode === "gameover" ? `↻ ${t("arcade.playAgain")}` : `▶ ${t("arcade.pause.resume")}`}
                        closeLabel={sheet.mode === "gameover" ? t("kiosk.backToShelf") : undefined}
                        backdropCloses={sheet.mode !== "gameover"}
                        onPlay={sheetPrimary}
                        onClose={sheetClose}
                    />
                </div>
            ) : null}
        </div>
    );
}

function KioskRoundButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" onClick={onClick} aria-label={label} title={label}
            className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-solid border-white/30 bg-black/45 text-lg text-white opacity-70 backdrop-blur active:scale-90 [@media(hover:hover)]:opacity-30 [@media(hover:hover)]:hover:opacity-100">
            {children}
        </button>
    );
}

function KioskWideButton({ primary, onClick, children }: { primary?: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" onClick={onClick}
            className={primary
                ? "min-h-12 rounded-xl border-4 border-solid border-warning bg-warning px-5 text-title font-bold text-warning-foreground"
                : "min-h-12 rounded-xl border-4 border-solid border-border-strong bg-transparent px-5 text-title text-foreground"}>
            {children}
        </button>
    );
}
