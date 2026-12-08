"use client";

/**
 * The Arcade library (docs/specs/ARCADE_LIBRARY_REVIEW.md): one screen, a vertical list of titles
 * on the left and the focused row on the right. The first row is the composer of a new game: its
 * detail pane holds the reels (the recipe and the model), the instructions and the brief.
 *
 * Presentation and navigation only. Playing, the leaderboard sheet, the controls screen, starting a
 * run and the model choice stay in the page, which drives this component with `handle(action)`
 * (gamepad and keyboard) and the callbacks below.
 */

import {
    forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
    type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type TouchEvent as ReactTouchEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { computeBackgroundRunProgress, type BackgroundRunDto, type LeaderboardEntryDto, type LeaderboardProjectSummaryDto } from "@andy-code-cat/contracts";
import type { Project } from "@/lib/api/projects";
import { getLeaderboard } from "@/lib/api/arcade";
import { fetchThumbnailBlobUrl } from "@/components/ProjectCard";
import type { ArcadeAction } from "@/lib/arcade/gamepad";
import { ARCADE_WHEELS, randomArcadeRecipe, type ArcadeModelOption, type ArcadeOption, type ArcadeRecipe } from "@/lib/arcade/arcadeRecipe";
import { isNewGame } from "@/lib/arcade/shelf";
import {
    arcadeOptionIcon, buildArcadeRows, keepSelection, loadArcadeSort, nextArcadeSort, saveArcadeSort, sortArcadeGames,
    ARCADE_SORTS, type ArcadeLibraryRow, type ArcadeSort,
} from "@/lib/arcade/library";
import css from "./ArcadeLibrary.module.css";

type Row = ArcadeLibraryRow<Project, BackgroundRunDto>;

export interface ArcadeLibraryHandle {
    /** A gamepad or keyboard action from the page (the page owns the input listeners). */
    handle(action: ArcadeAction): void;
}

export interface ArcadeLibraryProps {
    token: string | null;
    games: Project[];
    recentGames: string[];
    best: ReadonlyMap<string, LeaderboardProjectSummaryDto>;
    writing: BackgroundRunDto[];
    failed: BackgroundRunDto[];
    loading: boolean;
    error: string | null;
    lang: "it" | "en";
    modelOptions: ArcadeModelOption[];
    modelIndex: number;
    onTurnModel: (delta: number) => void;
    /** "Linee guida": the projects a new game can inherit brief, style and brand from. */
    guideOptions: Project[];
    /** The chosen guide, null for none. */
    guideId: string | null;
    onGuideChange: (projectId: string | null) => void;
    creating: boolean;
    onPlay: (project: Project) => void;
    onBoard: (project: Project) => void;
    onControls: () => void;
    onExit: () => void;
    /** Starts the run; true when it started (the composer then becomes the "being written" row). */
    onCreate: (recipe: ArcadeRecipe, surprise: boolean, proposed: boolean) => Promise<boolean>;
    /** "Sorprendimi": Andy's title and story for the drawn recipe, or null when the call failed. */
    onPropose?: (recipe: ArcadeRecipe) => Promise<{ title: string; story: string } | null>;
    onRetry: (run: BackgroundRunDto) => void;
    /** Games with a workspace turn running on them ("Migliora questo gioco" or the chat). */
    improving?: ReadonlySet<string>;
    /** Opens "Migliora questo gioco" for a game. */
    onImprove?: (project: Project) => void;
}

const MODEL_REEL = ARCADE_WHEELS.length;
const SPIN_MS = 1100;
const SPIN_STAGGER_MS = 300;
const PHONE_QUERY = "(max-width: 640px)";

/** Thumbnails fetched once per version and kept for the life of the page. */
const thumbCache = new Map<string, Promise<string | null>>();
function useThumb(project: Project | undefined): string | null {
    const [url, setUrl] = useState<string | null>(null);
    const key = project?.activeThumbnailSnapshotId ? `${project.id}:${project.activeThumbnailSnapshotId}` : null;
    useEffect(() => {
        if (!key || !project?.activeThumbnailSnapshotId) { setUrl(null); return; }
        let live = true;
        if (!thumbCache.has(key)) thumbCache.set(key, fetchThumbnailBlobUrl(project.id, project.activeThumbnailSnapshotId).catch(() => null));
        void thumbCache.get(key)!.then((result) => { if (live) setUrl(result); });
        return () => { live = false; };
    }, [key, project?.id, project?.activeThumbnailSnapshotId]);
    return url;
}

function hueOf(id: string) {
    return (id.charCodeAt(0) * 37 + id.charCodeAt(id.length - 1) * 11) % 360;
}
function cover(id: string): CSSProperties {
    const hue = hueOf(id);
    return { background: `linear-gradient(135deg, hsl(${hue} 70% 25%), hsl(${(hue + 60) % 360} 70% 12%))` };
}

function Thumb({ project, className }: { project: Project; className: string }) {
    const url = useThumb(project);
    return <span className={className} style={cover(project.id)}>{url ? <img src={url} alt="" draggable={false} /> : null}</span>;
}

function usePhone(): boolean {
    const [phone, setPhone] = useState(false);
    useEffect(() => {
        const query = window.matchMedia(PHONE_QUERY);
        const update = () => setPhone(query.matches);
        update();
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);
    return phone;
}

export const ArcadeLibrary = forwardRef<ArcadeLibraryHandle, ArcadeLibraryProps>(function ArcadeLibrary(props, ref) {
    const { token, games, recentGames, best, writing, failed, loading, error, lang, modelOptions, modelIndex, onTurnModel, guideOptions, guideId, onGuideChange, creating, onPlay, onBoard, onControls, onExit, onCreate, onPropose, onRetry, improving, onImprove } = props;
    const { t } = useTranslation();
    const phone = usePhone();
    const [sort, setSort] = useState<ArcadeSort>("recent");
    const [sel, setSel] = useState(0);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [usingPad, setUsingPad] = useState(false);
    // Composer
    const [recipe, setRecipe] = useState<ArcadeRecipe>(() => ({ genre: "platformer", style: "pixel-8bit", setting: "neon-city", hero: "cat-astronaut", twist: "none", extra: "" }));
    const [surprise, setSurprise] = useState(false);
    const [composing, setComposing] = useState(false);
    const [reelFocus, setReelFocus] = useState(0);
    const [spinning, setSpinning] = useState(false);
    const [shown, setShown] = useState<number[] | null>(null); // reel positions while spinning
    const spinTimers = useRef<number[]>([]);
    // Andy's proposal after a spin: while it is written "Crea" waits; the text it wrote is kept to
    // know whether the brief is still Andy's (cleared when a reel is turned) or the player's.
    const [proposing, setProposing] = useState(false);
    const [andyBrief, setAndyBrief] = useState<string | null>(null);
    const proposalSeq = useRef(0);
    const reelDrag = useRef<number | null>(null);

    useEffect(() => { setSort(loadArcadeSort()); }, []);
    useEffect(() => () => spinTimers.current.forEach((timer) => window.clearTimeout(timer)), []);

    const sorted = useMemo(() => sortArcadeGames(games, sort, { recent: recentGames, best, locale: lang }), [games, sort, recentGames, best, lang]);
    const rows = useMemo<Row[]>(() => buildArcadeRows(sorted, writing, failed), [sorted, writing, failed]);

    // Keep the same row selected when the list changes (a run lands, the order changes).
    const previousRows = useRef<Row[]>(rows);
    useEffect(() => {
        if (previousRows.current !== rows) {
            const before = previousRows.current[sel];
            previousRows.current = rows;
            setSel((current) => keepSelection(before, rows, current));
        }
    }, [rows, sel]);
    // First load: the first game rather than the composer.
    const firstLoad = useRef(true);
    useEffect(() => {
        if (!firstLoad.current || loading) return;
        firstLoad.current = false;
        const firstGame = rows.findIndex((row) => row.kind === "game");
        if (firstGame > 0) setSel(firstGame);
    }, [loading, rows]);

    const row = rows[Math.min(sel, rows.length - 1)];
    const selGame = row?.kind === "game" ? row.game : undefined;

    // Leaderboard of the focused game, fetched once per game and score summary.
    const [boards, setBoards] = useState<Map<string, LeaderboardEntryDto[]>>(new Map());
    useEffect(() => {
        if (!token || !selGame || boards.has(selGame.id)) return;
        let live = true;
        const id = selGame.id;
        const timer = window.setTimeout(() => {
            void getLeaderboard(token, id)
                .then(({ entries }) => { if (live) setBoards((current) => new Map(current).set(id, entries)); })
                .catch(() => { if (live) setBoards((current) => new Map(current).set(id, [])); });
        }, 150);
        return () => { live = false; window.clearTimeout(timer); };
    }, [token, selGame, boards]);
    // New scores (the summary changed): fetch the boards again. The summary is reloaded often while a
    // game is being written, so the comparison is on the scores, not on the object.
    const bestKey = useMemo(() => [...best.values()].map((b) => `${b.projectId}:${b.entries}:${b.best.score}`).join("|"), [best]);
    useEffect(() => { setBoards(new Map()); }, [bestKey]);

    // ── list: the selected row stays at eye height (large layouts) ──────────────
    const listRef = useRef<HTMLDivElement>(null);
    const railRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const list = listRef.current, rail = railRef.current;
        if (!list || !rail) return;
        const current = rail.querySelector<HTMLElement>(`[data-row="${sel}"]`);
        if (!current) return;
        if (phone) { if (usingPad) current.scrollIntoView({ block: "nearest" }); return; }
        rail.style.transform = `translateY(${Math.round(list.clientHeight * 0.42 - current.offsetTop - current.offsetHeight / 2)}px)`;
    }, [sel, rows, phone, usingPad]);

    const move = useCallback((delta: number) => {
        setComposing(false);
        setSel((current) => Math.max(0, Math.min(rows.length - 1, current + delta)));
    }, [rows.length]);

    const changeSort = useCallback((next: ArcadeSort) => {
        setSort(next);
        saveArcadeSort(next);
    }, []);

    // ── composer ─────────────────────────────────────────────────────────────
    const reelOptions = (index: number): readonly ArcadeOption[] => ARCADE_WHEELS[index]!.options as readonly ArcadeOption[];
    const reelPosition = (index: number): number => {
        if (index === MODEL_REEL) return modelIndex;
        if (shown) return shown[index]!;
        const wheel = ARCADE_WHEELS[index]!;
        return Math.max(0, reelOptions(index).findIndex((option) => option.id === recipe[wheel.key]));
    };

    const openComposer = useCallback(() => {
        setSel(0);
        setComposing(true);
        if (phone) setSheetOpen(true);
    }, [phone]);

    const turnReel = useCallback((index: number, delta: number) => {
        if (spinning) return;
        setComposing(true);
        setReelFocus(index);
        if (index === MODEL_REEL) { onTurnModel(delta); return; }
        const wheel = ARCADE_WHEELS[index]!;
        const options = wheel.options as readonly ArcadeOption[];
        setRecipe((current) => {
            const at = options.findIndex((option) => option.id === current[wheel.key]);
            return { ...current, [wheel.key]: options[(at + delta + options.length) % options.length]!.id };
        });
        // Chosen by hand: no longer a surprise, and Andy's proposal no longer matches the reels.
        setSurprise(false);
        proposalSeq.current += 1;
        setProposing(false);
        setRecipe((current) => (andyBrief !== null && current.extra === andyBrief ? { ...current, extra: "" } : current));
        setAndyBrief(null);
    }, [spinning, onTurnModel, andyBrief]);

    const propose = useCallback(async (target: ArcadeRecipe) => {
        if (!onPropose) return;
        const seq = ++proposalSeq.current;
        setProposing(true);
        const proposal = await onPropose(target);
        if (seq !== proposalSeq.current) return; // a reel was turned or another spin started meanwhile
        setProposing(false);
        if (!proposal) return;
        const text = [proposal.title, proposal.story].filter(Boolean).join("\n").slice(0, 600);
        setRecipe((current) => ({ ...current, extra: text }));
        setAndyBrief(text);
    }, [onPropose]);

    const spin = useCallback(() => {
        if (spinning || creating || proposing) return;
        setComposing(true);
        const target = randomArcadeRecipe();
        const goal = ARCADE_WHEELS.map((wheel) => Math.max(0, (wheel.options as readonly ArcadeOption[]).findIndex((option) => option.id === target[wheel.key])));
        const start = ARCADE_WHEELS.map((wheel) => Math.max(0, (wheel.options as readonly ArcadeOption[]).findIndex((option) => option.id === recipe[wheel.key])));
        setSpinning(true);
        setShown(start);
        const startedAt = performance.now();
        const step = () => {
            const elapsed = performance.now() - startedAt;
            let done = true;
            const next = goal.map((g, index) => {
                const stopAt = SPIN_MS + index * SPIN_STAGGER_MS;
                if (elapsed >= stopAt) return g;
                done = false;
                return (start[index]! + Math.floor(elapsed / 70) + index) % reelOptions(index).length;
            });
            setShown(next);
            if (done) {
                // A brief Andy wrote for the previous spin goes; one the player wrote stays.
                setRecipe((current) => ({ ...target, extra: andyBrief !== null && current.extra === andyBrief ? "" : current.extra }));
                setAndyBrief(null);
                setShown(null);
                setSpinning(false);
                setSurprise(true);
                void propose({ ...target, extra: "" });
                return;
            }
            spinTimers.current.push(window.setTimeout(step, 70));
        };
        step();
    }, [spinning, creating, proposing, recipe, andyBrief, propose]);

    const create = useCallback(async () => {
        if (spinning || creating || proposing) return;
        const proposed = andyBrief !== null && recipe.extra.trim() !== "";
        const started = await onCreate(recipe, surprise, proposed);
        if (started) {
            setComposing(false);
            setSurprise(false);
            setAndyBrief(null);
            setRecipe((current) => ({ ...current, extra: "" }));
            setSheetOpen(false);
            setSel(1); // the run being written, at the top of the list
        }
    }, [spinning, creating, proposing, onCreate, recipe, surprise, andyBrief]);

    // ── one entry point for controller and keyboard ──────────────────────────
    const handle = useCallback((action: ArcadeAction) => {
        setUsingPad(true);
        const current = rows[sel];
        if (current?.kind === "new" && composing) {
            if (action === "left") setReelFocus((f) => Math.max(0, f - 1));
            else if (action === "right") setReelFocus((f) => Math.min(MODEL_REEL, f + 1));
            else if (action === "up" || action === "down") turnReel(reelFocus, action === "up" ? -1 : 1);
            else if (action === "a") turnReel(reelFocus, 1);
            else if (action === "x") spin();
            else if (action === "start") void create();
            else if (action === "b") { setComposing(false); setSheetOpen(false); }
            else if (action === "select") onControls();
            return;
        }
        if (action === "b" && sheetOpen) { setSheetOpen(false); return; }
        if (action === "up") move(-1);
        else if (action === "down") move(1);
        else if (action === "left") move(-5);
        else if (action === "right") { if (current?.kind === "new") openComposer(); else move(5); }
        else if (action === "x") { if (current?.kind === "new") { openComposer(); spin(); } else changeSort(nextArcadeSort(sort)); }
        else if (action === "y") { if (current?.kind === "game") onBoard(current.game); }
        else if (action === "select") onControls();
        else if (action === "b") onExit();
        // Enter on the keyboard is START: it confirms the selected row, as A does (owner, 2026-12-07).
        else if (action === "a" || action === "start") {
            if (current?.kind === "new") openComposer();
            else if (current?.kind === "game") onPlay(current.game);
            else if (current?.kind === "failed") onRetry(current.run);
        }
    }, [rows, sel, composing, reelFocus, turnReel, spin, create, onControls, sheetOpen, move, openComposer, changeSort, sort, onBoard, onExit, onPlay, onRetry]);

    useImperativeHandle(ref, () => ({ handle }), [handle]);

    // The pointer hides while a controller or the keyboard is used, and comes back with the mouse.
    useEffect(() => {
        const onMouse = () => setUsingPad(false);
        window.addEventListener("mousemove", onMouse);
        window.addEventListener("touchstart", onMouse, { passive: true });
        return () => { window.removeEventListener("mousemove", onMouse); window.removeEventListener("touchstart", onMouse); };
    }, []);

    // ── mouse wheel and touch drag on the list (large layouts) ───────────────
    const wheelAcc = useRef(0);
    const drag = useRef<{ y: number; moved: boolean } | null>(null);
    const dragMoved = useRef(false);
    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        const onWheel = (event: WheelEvent) => {
            if (window.matchMedia(PHONE_QUERY).matches) return;
            event.preventDefault();
            wheelAcc.current += event.deltaY;
            while (Math.abs(wheelAcc.current) >= 40) {
                move(Math.sign(wheelAcc.current));
                wheelAcc.current -= Math.sign(wheelAcc.current) * 40;
            }
        };
        list.addEventListener("wheel", onWheel, { passive: false });
        return () => list.removeEventListener("wheel", onWheel);
    }, [move]);

    // ── phone sheet: closes with ✕, B, or by dragging it down ────────────────
    const detRef = useRef<HTMLDivElement>(null);
    const sheetDrag = useRef<{ y: number; dy: number } | null>(null);
    const onSheetTouchStart = (event: ReactTouchEvent) => {
        if (!phone || !sheetOpen) return;
        const target = event.target as HTMLElement;
        const onGrab = target.dataset.grab === "1";
        if (!onGrab && target.closest("textarea,button,select,[data-reels]")) return;
        if (onGrab || (detRef.current?.scrollTop ?? 0) <= 0) sheetDrag.current = { y: event.touches[0]!.clientY, dy: 0 };
    };
    const onSheetTouchMove = (event: ReactTouchEvent) => {
        const state = sheetDrag.current;
        if (!state || !detRef.current) return;
        state.dy = event.touches[0]!.clientY - state.y;
        if (state.dy > 0) {
            detRef.current.classList.add(css.dragging!);
            detRef.current.style.setProperty("--drag", `${state.dy}px`);
        }
    };
    const onSheetTouchEnd = () => {
        const state = sheetDrag.current;
        sheetDrag.current = null;
        if (!state || !detRef.current) return;
        detRef.current.classList.remove(css.dragging!);
        detRef.current.style.removeProperty("--drag");
        if (state.dy > 110) { setSheetOpen(false); setComposing(false); }
    };

    // ── rendering ────────────────────────────────────────────────────────────
    const now = Date.now();
    const fmtDate = (value: string) => new Date(value).toLocaleDateString(lang === "en" ? "en-GB" : "it-IT", { day: "numeric", month: "short", year: "numeric" });
    const fmtNum = (value: number) => value.toLocaleString(lang === "en" ? "en-GB" : "it-IT");
    const fmtEur = (value: number) => value.toLocaleString(lang === "en" ? "en-GB" : "it-IT", { style: "currency", currency: "EUR" });
    const modelLabel = (index: number) => {
        const option = modelOptions[index];
        if (!option) return t("arcade.modelAuto");
        return option.ref === null ? t("arcade.modelAuto") : option.label;
    };
    const runTitle = (run: BackgroundRunDto) => run.projectName || t("arcade.newGame");

    const firstGame = rows.findIndex((r) => r.kind === "game");
    const sortLabel = (value: ArcadeSort) => t(`arcade.lib.sort.${value}`);

    const listRows = rows.map((r, index) => {
        const selected = index === sel;
        const style = { opacity: phone ? 1 : Math.max(0.35, 1 - Math.abs(index - sel) * 0.09) };
        const choose = (event: ReactMouseEvent) => {
            if (dragMoved.current) return;
            const pill = (event.target as HTMLElement).closest("[data-pill]");
            if (r.kind === "new") { openComposer(); return; }
            if (pill) { setSel(index); if (r.kind === "game") onPlay(r.game); if (r.kind === "failed") onRetry(r.run); return; }
            if (phone) { setSel(index); setComposing(false); setSheetOpen(true); return; }
            if (selected && r.kind === "game") onPlay(r.game);
            else { setSel(index); setComposing(false); }
        };
        if (r.kind === "new") {
            return (
                <div key="new" data-row={index} className={`${css.row} ${css.rowNew} ${selected ? css.sel : ""}`} style={style} onClick={choose}>
                    <span className={css.th}>＋</span>
                    <span className={css.tx}><span className={css.t}><span>{t("arcade.newGame")}</span></span><span className={css.s}>{t("arcade.lib.newSub")}</span></span>
                    <span className={css.k}>START</span>
                    <button type="button" data-pill className={`${css.get} ${css.getSolid}`}>{t("arcade.lib.create")}</button>
                </div>
            );
        }
        if (r.kind === "writing") {
            const progress = computeBackgroundRunProgress(r.run, now);
            return (
                <div key={r.run.id} data-row={index} className={`${css.row} ${css.rowWriting} ${selected ? css.sel : ""}`} style={style} onClick={choose}>
                    <span className={css.th}>⌨️</span>
                    <span className={css.tx}>
                        <span className={css.t}><span>{runTitle(r.run)}</span></span>
                        <span className={css.s}><i className={css.spin} aria-hidden /> {t("arcade.lib.writing")} · {Math.round(progress.percent)}%</span>
                    </span>
                    <span className={css.r}>{progress.remainingMs ? `~${Math.max(1, Math.round(progress.remainingMs / 60000))} min` : ""}</span>
                </div>
            );
        }
        if (r.kind === "failed") {
            return (
                <div key={r.run.id} data-row={index} className={`${css.row} ${css.rowFailed} ${selected ? css.sel : ""}`} style={style} onClick={choose}>
                    <span className={css.th}>!</span>
                    <span className={css.tx}><span className={css.t}><span>{runTitle(r.run)}</span></span><span className={css.s}>{t("arcade.forgeFailed")}</span></span>
                    <button type="button" data-pill className={css.get}>{t("arcade.lib.retry")}</button>
                </div>
            );
        }
        const game = r.game;
        const top = best.get(game.id);
        const artifact = game.artifactStatus?.artifact ?? null;
        const classic = !artifact || !artifact.capabilities.includes("arcade") || artifact.sdk === "none";
        const tag = game.siteMeta?.tags?.[0];
        return (
            <div key={game.id} data-row={index} className={`${css.row} ${selected ? css.sel : ""}`} style={style} onClick={choose}>
                <Thumb project={game} className={css.th!} />
                <span className={css.tx}>
                    <span className={css.t}><span>{game.name}</span>{isNewGame(game, recentGames, now) ? <span className={css.nb}>{t("arcade.newBadge")}</span> : null}</span>
                    <span className={css.s}><i>{fmtDate(game.createdAt)}</i> · {classic ? t("arcade.chip.classic") : t("arcade.chip.sdk", { major: artifact!.sdk })}{improving?.has(game.id) ? <> · <em><i className={css.spin} aria-hidden /> {t("arcade.improve.chip")}</em></> : tag ? <> <em>#{tag}</em></> : null}</span>
                </span>
                <span className={`${css.r} ${top ? css.gold : ""}`}>{top ? `🏆 ${fmtNum(top.best.score)}` : ""}</span>
                <button type="button" data-pill className={css.get}>{t("arcade.lib.play")}</button>
            </div>
        );
    });
    // "Your games · n" sits before the first game row.
    const railChildren = listRows.flatMap((element, index) => (index === firstGame ? [<div key="sep" className={css.sep}>{t("arcade.lib.yourGames")} · {sorted.length}</div>, element] : [element]));

    const isComposer = row?.kind === "new";
    const busy = spinning || creating || proposing;

    let detail: ReactNode = null;
    if (row?.kind === "game") {
        const game = row.game;
        const entries = boards.get(game.id);
        const artifact = game.artifactStatus?.artifact ?? null;
        const classic = !artifact || !artifact.capabilities.includes("arcade") || artifact.sdk === "none";
        detail = (
            <>
                <div className={css.hero}>
                    <button type="button" className={css.pv} onClick={() => onPlay(game)} aria-label={t("arcade.play")}>
                        <Thumb project={game} className={css.pvFill!} />
                    </button>
                    <div className={css.lb}>
                        <h3><span>{t("arcade.leaderboard")}</span><span>{entries?.length ? `TOP ${Math.min(5, entries.length)}` : ""}</span></h3>
                        {entries === undefined ? <div className={css.lbEmpty}>…</div>
                            : entries.length === 0 ? <div className={css.lbEmpty}>{t("arcade.lib.noScores")}</div>
                                : entries.slice(0, 5).map((entry, i) => (
                                    <div key={entry.id} className={`${css.lr} ${i === 0 ? css.first : ""}`}><span>{i + 1}</span><span>{entry.player}</span><span>{fmtNum(entry.score)}</span></div>
                                ))}
                    </div>
                </div>
                <div className={css.head}>
                    <div>
                        <h2 className={css.tt}>{game.name}</h2>
                        <div className={css.chips}>
                            {isNewGame(game, recentGames, now) ? <span className={`${css.chip} ${css.chipPk}`}>{t("arcade.newBadge")}</span> : null}
                            {improving?.has(game.id) ? <span className={`${css.chip} ${css.chipPk}`}><i className={css.spin} aria-hidden /> {t("arcade.improve.chip")}</span> : null}
                            {game.publishedUrl ? <span className={`${css.chip} ${css.chipOk}`}>● {t("arcade.lib.published")}</span> : null}
                            <span className={css.chip}>{classic ? t("arcade.chip.classic") : t("arcade.chip.sdk", { major: artifact!.sdk })}</span>
                            {artifact?.capabilities.includes("saves") ? <span className={css.chip}>💾 {t("arcade.chip.saves")}</span> : null}
                            {artifact?.capabilities.includes("sound") ? <span className={css.chip}>🔊 {t("arcade.chip.sound")}</span> : null}
                        </div>
                        {game.siteMeta?.tags?.length ? <div className={css.tags}>{game.siteMeta.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div> : null}
                    </div>
                    <div className={css.acts}>
                        <button type="button" className={`${css.btn} ${css.btnP}`} onClick={() => onPlay(game)}>▶ {t("arcade.play")} <span className={`${css.k} ${css.kA}`}>A</span></button>
                        <button type="button" className={css.btn} onClick={() => onBoard(game)}>{t("arcade.leaderboard")} <span className={`${css.k} ${css.kY}`}>Y</span></button>
                        {onImprove ? (
                            <button type="button" className={`${css.btn} ${css.btnS}`} disabled={improving?.has(game.id)} onClick={() => onImprove(game)}
                                title={t("arcade.improve.eyebrow")}>✨ {t("arcade.improve.button")}</button>
                        ) : null}
                    </div>
                </div>
                <div className={css.syn}>{game.siteMeta?.synopsis ? game.siteMeta.synopsis : null}</div>
                <div className={css.meta}>
                    <span>{t("arcade.lib.created")} <b>{fmtDate(game.createdAt)}</b></span>
                    {recentGames.includes(game.id) ? <span>{t("arcade.lib.playedHere")}</span> : null}
                    {typeof game.totalCostEur === "number" && game.totalCostEur > 0 ? <span>{t("arcade.lib.cost")} <b>{fmtEur(game.totalCostEur)}</b></span> : null}
                </div>
            </>
        );
    } else if (row?.kind === "writing" || row?.kind === "failed") {
        const run = row.run;
        const failedRun = row.kind === "failed";
        const progress = computeBackgroundRunProgress(run, now);
        detail = (
            <>
                <div className={css.hero}>
                    <div className={css.pv}>
                        <span className={css.pvBig}>{failedRun ? "😿" : "🐱⌨️"}</span>
                        {failedRun ? null : <span className={css.pvTag}>{t("arcade.lib.writingTag")}</span>}
                    </div>
                    <div className={css.lb}><h3><span>{t("arcade.leaderboard")}</span></h3><div className={css.lbEmpty}>{failedRun ? "—" : t("arcade.lib.boardLater")}</div></div>
                </div>
                <div className={css.head}>
                    <div>
                        <h2 className={css.tt}>{runTitle(run)}</h2>
                        <div className={css.chips}>{failedRun ? <span className={`${css.chip} ${css.chipBad}`}>{t("arcade.lib.failedChip")}</span> : <span className={`${css.chip} ${css.chipPk}`}><i className={css.spin} aria-hidden /> {t("arcade.lib.writingChip")}</span>}</div>
                        {failedRun ? null : <div className={css.progress}><i style={{ width: `${Math.round(progress.percent)}%` }} /></div>}
                    </div>
                    <div className={css.acts}>
                        {failedRun ? <button type="button" className={`${css.btn} ${css.btnP}`} onClick={() => onRetry(run)}>↻ {t("arcade.lib.retry")}</button> : null}
                    </div>
                </div>
                <div className={css.syn}>{failedRun ? `${t("arcade.lib.failedBody")}${run.error?.message ? ` (${run.error.message})` : ""}` : t("arcade.lib.writingBody")}</div>
                <div className={css.meta}>
                    {failedRun ? null : <span>{Math.round(progress.percent)}%</span>}
                    {!failedRun && progress.remainingMs ? <span>{t("arcade.lib.readyIn")} <b>~{Math.max(1, Math.round(progress.remainingMs / 60000))} min</b></span> : null}
                </div>
            </>
        );
    } else if (isComposer) {
        const reels = Array.from({ length: MODEL_REEL + 1 }, (_, index) => {
            const isModel = index === MODEL_REEL;
            const count = isModel ? Math.max(1, modelOptions.length) : reelOptions(index).length;
            const at = reelPosition(index);
            const item = (offset: number) => {
                const position = ((at + offset) % count + count) % count;
                if (isModel) return { icon: position === 0 ? "✨" : "🧠", name: modelLabel(position) };
                const option = reelOptions(index)[position]!;
                return { icon: arcadeOptionIcon(option.id), name: lang === "en" ? option.en : option.it };
            };
            const focused = composing && reelFocus === index;
            return (
                <div key={index} data-reels className={`${css.reel} ${isModel ? css.reelModel : ""} ${focused ? css.reelFocus : ""}`}
                    onWheel={(event) => { event.stopPropagation(); turnReel(index, Math.sign(event.deltaY)); }}
                    onPointerDown={(event) => { reelDrag.current = event.clientY; }}
                    onPointerUp={(event) => {
                        if (reelDrag.current === null) return;
                        const dy = event.clientY - reelDrag.current;
                        reelDrag.current = null;
                        if (Math.abs(dy) > 18) turnReel(index, dy < 0 ? 1 : -1);
                    }}>
                    <span className={css.reelLabel}>{isModel ? t("arcade.wheel.model") : t(`arcade.wheel.${ARCADE_WHEELS[index]!.key}`)}</span>
                    <button type="button" className={css.reelArrow} onClick={() => turnReel(index, -1)} aria-label="previous">▲</button>
                    <div className={css.reelWin} onClick={() => { setComposing(true); setReelFocus(index); }}>
                        {[-1, 0, 1].map((offset) => {
                            const shownItem = item(offset);
                            return (
                                <div key={offset === 0 ? `c${at}` : offset} className={`${css.reelItem} ${offset === 0 ? css.reelCur : ""}`} title={shownItem.name}>
                                    <span>{shownItem.icon}</span><span>{shownItem.name}</span>
                                </div>
                            );
                        })}
                    </div>
                    <button type="button" className={css.reelArrow} onClick={() => turnReel(index, 1)} aria-label="next">▼</button>
                </div>
            );
        });
        detail = (
            <>
                <div className={css.hero}>
                    <div className={css.reels}>{reels}</div>
                    <div className={css.lb}>
                        <h3><span>{t("arcade.lib.howTitle")}</span></h3>
                        <ol className={css.how}>
                            <li><b>{t("arcade.lib.howReels")}</b> {usingPad ? t("arcade.lib.howReelsPad") : t("arcade.lib.howReelsTouch")}</li>
                            <li><b>{t("arcade.surprise")}{usingPad ? " (X)" : ""}:</b> {t("arcade.lib.howSurprise")}</li>
                            <li><b>{t("arcade.lib.howBrief")}</b> {t("arcade.lib.howBriefBody")}</li>
                            <li><b>{t("arcade.create")}{usingPad ? " (START)" : ""}:</b> {t("arcade.lib.howCreate")}</li>
                        </ol>
                    </div>
                </div>
                <div className={css.head}>
                    <div>
                        <h2 className={css.tt}>{t("arcade.newGame")}</h2>
                        {surprise ? <div className={css.chips}><span className={`${css.chip} ${css.chipPk}`}>✨ {t("arcade.lib.surprised")}</span></div> : null}
                    </div>
                    <div className={css.acts}>
                        <button type="button" className={`${css.btn} ${css.btnS}`} disabled={busy} onClick={spin}>✨ {t("arcade.surprise")} <span className={`${css.k} ${css.kX}`}>X</span></button>
                        <button type="button" className={`${css.btn} ${css.btnP}`} disabled={busy} onClick={() => void create()}>{creating ? "…" : `▶ ${t("arcade.create")}`} <span className={css.k}>START</span></button>
                    </div>
                </div>
                <div className={css.syn}>
                    <div className={`${css.brief} ${proposing ? css.briefLoading : ""}`} aria-busy={proposing}>
                        {proposing ? <span className={css.briefStatus}>✨ {t("arcade.lib.proposing")}</span> : null}
                        <textarea
                            readOnly={proposing}
                            value={recipe.extra}
                            maxLength={600}
                            onFocus={() => setComposing(true)}
                            onChange={(event) => { setAndyBrief(null); setRecipe((current) => ({ ...current, extra: event.target.value })); }}
                            placeholder={surprise ? t("arcade.lib.briefSurprise") : t("arcade.lib.briefPlaceholder")}
                        />
                    </div>
                </div>
                <div className={css.meta}>
                    <label className={css.guide} title={t("arcade.lib.guideHint")}>
                        <span>{t("arcade.lib.guide")}</span>
                        <select value={guideId ?? ""} disabled={busy} onFocus={() => setComposing(true)}
                            onChange={(event) => onGuideChange(event.target.value || null)}>
                            <option value="">{t("arcade.lib.guideNone")}</option>
                            {guideOptions.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                        </select>
                    </label>
                    <span>{t("arcade.createHint")}</span>
                </div>
            </>
        );
    }

    const legend: Array<[ArcadeAction, string, string, string?, boolean?]> = isComposer && composing
        ? [["right", "◀▶", t("arcade.lib.legend.reel")], ["down", "▲▼", t("arcade.lib.legend.turn")], ["x", "X", t("arcade.surprise"), css.kX], ["start", "START", t("arcade.create")], ["b", "B", t("arcade.library"), css.kB]]
        : [["down", "▲▼", t("arcade.lib.legend.choose")], ["a", "A", t("arcade.play"), css.kA], ["x", "X", t("arcade.lib.legend.sort"), css.kX], ["y", "Y", t("arcade.leaderboard"), css.kY, true], ["select", "SELECT", t("arcade.controls"), undefined, true]];

    return (
        <div className={`${css.app} ${usingPad ? css.noCursor : ""}`} role="main">
            <div className={css.top}>
                <span className={css.brand}>🐱 Andy Arcade</span>
                <span className={css.spacer} />
                <button type="button" className={`${css.tb} ${css.sortBtn}`} onClick={() => changeSort(nextArcadeSort(sort))}><span className={`${css.k} ${css.kX}`}>X</span> <b>{sortLabel(sort)}</b></button>
                <button type="button" className={`${css.tb} ${css.ctrlBtn}`} onClick={onControls}><span className={css.k}>SELECT</span> {t("arcade.controls")}</button>
                <button type="button" className={css.tb} onClick={onExit} title={t("arcade.dashboard")}>✕ <span className={css.optHide}>{t("arcade.lib.exit")}</span></button>
                <button type="button" className={`${css.tb} ${css.newBtn}`} onClick={openComposer}>＋ {t("arcade.lib.new")}</button>
                <div className={css.sorts}>
                    {ARCADE_SORTS.map((value) => <button type="button" key={value} className={value === sort ? css.on : ""} onClick={() => changeSort(value)}>{sortLabel(value)}</button>)}
                </div>
            </div>

            <div className={css.list} ref={listRef}
                onPointerDown={(event) => { if (event.pointerType === "mouse" || phone) return; drag.current = { y: event.clientY, moved: false }; dragMoved.current = false; }}
                onPointerMove={(event) => {
                    const state = drag.current;
                    if (!state) return;
                    const height = railRef.current?.querySelector<HTMLElement>("[data-row]")?.offsetHeight ?? 56;
                    const d = state.y - event.clientY;
                    if (Math.abs(d) >= height * 0.6) { move(Math.sign(d) * Math.max(1, Math.round(Math.abs(d) / height))); state.y = event.clientY; dragMoved.current = true; }
                }}
                onPointerUp={() => { drag.current = null; window.setTimeout(() => { dragMoved.current = false; }, 0); }}>
                <div className={css.rail} ref={railRef}>
                    {railChildren}
                    {loading ? <div className={css.empty}>{t("arcade.loading")}</div> : null}
                    {error ? <div className={css.empty}>{error}</div> : null}
                    {!loading && !error && sorted.length === 0 ? <div className={css.empty}>{t("arcade.empty")}</div> : null}
                </div>
            </div>

            <div ref={detRef} className={`${css.det} ${isComposer ? css.composing : ""} ${sheetOpen ? css.detOpen : ""}`}
                onTouchStart={onSheetTouchStart} onTouchMove={onSheetTouchMove} onTouchEnd={onSheetTouchEnd}>
                <button type="button" className={css.grab} data-grab="1" aria-label={t("arcade.close")} onClick={() => setSheetOpen(false)} />
                <button type="button" className={css.shut} aria-label={t("arcade.close")} onClick={() => { setSheetOpen(false); setComposing(false); }}>✕</button>
                {detail}
            </div>

            <div className={`${css.legend} ${usingPad ? css.padLegend : ""}`}>
                {legend.map(([action, key, text, keyClass, hideNarrow]) => (
                    <button type="button" key={action} className={hideNarrow ? css.optHide : ""} onClick={() => handle(action)}>
                        <span className={`${css.k} ${keyClass ?? ""}`}>{key}</span> {text}
                    </button>
                ))}
            </div>
        </div>
    );
});
