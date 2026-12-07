"use client";

/**
 * "Migliora questo gioco" (ARCADE_LIBRARY_REVIEW.md §9): the player writes or dictates what to
 * change, the Arcade adds what it measured during the game, and the message goes to the game's
 * chat as a background workspace turn (startProjectChatTurn) — the same turn as one written in the
 * workspace, so it is found there afterwards. Keyboard: typing goes to the text, Esc / B closes,
 * Ctrl/⌘+Enter or START sends.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSpeechDictation } from "@/hooks/useSpeechDictation";
import {
    addSuggestion,
    buildImproveMessage,
    canSendImprovement,
    IMPROVE_REPORT_MAX_CHARS,
    IMPROVE_SUGGESTIONS,
    type ArcadeGameIssue,
} from "@/lib/arcade/improve";
import { startProjectChatTurn } from "@/lib/workspace/workspaceTurnRequest";
import css from "./ArcadeImprove.module.css";

export interface ArcadeImproveSheetHandle {
    /** START sends, B closes: the page routes the controller here while the sheet is open. */
    handle(action: "start" | "b"): void;
}

export interface ArcadeImproveSheetProps {
    token: string;
    projectId: string;
    gameName: string;
    lang: "it" | "en";
    /** What the Arcade measured during the last game of this project. */
    issues: readonly ArcadeGameIssue[];
    hung: boolean;
    onClose: () => void;
    /** The turn started: the page shows the "being improved" state. */
    onSent: (runId: string) => void;
}

export const ArcadeImproveSheet = forwardRef<ArcadeImproveSheetHandle, ArcadeImproveSheetProps>(function ArcadeImproveSheet(props, ref) {
    const { token, projectId, gameName, lang, issues, hung, onClose, onSent } = props;
    const { t } = useTranslation();
    const [report, setReport] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const textRef = useRef<HTMLTextAreaElement>(null);

    const { listening, supported, error: micError, toggle } = useSpeechDictation(report, (value) => setReport(value.slice(0, IMPROVE_REPORT_MAX_CHARS)), {
        notSupported: t("workspace.ui.voiceOnlyChrome"),
        micError: t("workspace.ui.voiceMicError"),
        unavailable: (code) => t("workspace.ui.voiceUnavailable", { error: code }),
    });

    useEffect(() => { textRef.current?.focus(); }, []);

    const canSend = canSendImprovement(report, issues, hung) && !sending;

    const send = useCallback(async () => {
        if (!canSendImprovement(report, issues, hung) || sending) return;
        setSending(true);
        setError(null);
        try {
            const message = buildImproveMessage({
                report: report.trim() || t("arcade.improve.onlyMeasured"),
                issues,
                hung,
                labels: {
                    heading: t("arcade.improve.heading"),
                    measured: t("arcade.improve.measuredHeading"),
                    hung: t("arcade.improve.hungLine"),
                    line: (line) => t("arcade.improve.line", { line }),
                },
            });
            const { run } = await startProjectChatTurn(token, projectId, message, { uiLanguage: lang });
            onSent(run.id);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setSending(false);
        }
    }, [report, issues, hung, sending, t, token, projectId, lang, onSent]);

    useImperativeHandle(ref, () => ({
        handle(action) {
            if (action === "b") { if (!sending) onClose(); }
            else void send();
        },
    }), [send, sending, onClose]);

    const measuredCount = issues.length + (hung ? 1 : 0);

    return (
        <div className={css.back} onClick={sending ? undefined : onClose} role="dialog" aria-modal="true" aria-labelledby="arcade-improve-title">
            <div className={css.panel} onClick={(event) => event.stopPropagation()}>
                <div>
                    <div className={css.eyebrow}>✨ {t("arcade.improve.eyebrow")}</div>
                    <h2 id="arcade-improve-title" className={css.title}>{gameName}</h2>
                    <p className={css.sub}>{t("arcade.improve.sub")}</p>
                </div>
                <div className={css.chips} aria-label={t("arcade.improve.quick")}>
                    {IMPROVE_SUGGESTIONS.map((id) => (
                        <button key={id} type="button" className={css.chip} disabled={sending}
                            onClick={() => { setReport((current) => addSuggestion(current, t(`arcade.improve.suggest.${id}`))); textRef.current?.focus(); }}>
                            {t(`arcade.improve.suggest.${id}`)}
                        </button>
                    ))}
                </div>
                <div className={css.field}>
                    <textarea
                        ref={textRef}
                        value={report}
                        maxLength={IMPROVE_REPORT_MAX_CHARS}
                        readOnly={sending}
                        placeholder={t("arcade.improve.placeholder")}
                        aria-label={t("arcade.improve.placeholder")}
                        onChange={(event) => setReport(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (!sending) onClose(); }
                            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void send(); }
                        }}
                    />
                    {supported ? (
                        <button type="button" className={`${css.mic} ${listening ? css.micOn : ""}`} onClick={toggle} disabled={sending}
                            aria-pressed={listening} aria-label={listening ? t("arcade.improve.micStop") : t("arcade.improve.mic")}>🎙</button>
                    ) : null}
                </div>
                {measuredCount > 0 ? (
                    <p className={css.measured}>🔎 <b>{t("arcade.improve.measured", { count: measuredCount })}</b> {t("arcade.improve.measuredNote")}</p>
                ) : null}
                {micError ? <p className={css.error}>{micError}</p> : null}
                {error ? <p className={css.error} role="alert">{error}</p> : null}
                <div className={css.acts}>
                    <button type="button" className={css.btn} onClick={onClose} disabled={sending}>{t("arcade.close")} <span className={`${css.k} ${css.kB}`}>B</span></button>
                    <button type="button" className={`${css.btn} ${css.btnP}`} onClick={() => void send()} disabled={!canSend}>
                        {sending ? t("arcade.improve.sending") : `✨ ${t("arcade.improve.send")}`} <span className={css.k}>START</span>
                    </button>
                </div>
                <p className={css.note}>{t("arcade.improve.note")}</p>
            </div>
        </div>
    );
});
