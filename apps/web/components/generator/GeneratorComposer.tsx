"use client";

import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Dices, Loader2, Undo2 } from "lucide-react";
import { generatorRun, type GeneratorConfig } from "@andy-code-cat/contracts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
    composerProposalPrompt, defaultComposerValues, drawComposerValues, proposalAsBrief, type ComposerValues,
} from "@/lib/generators/composer";

/** Section accents of the design system (UI_DESIGN_SYSTEM.md §4.1b), for the rows' icon tiles only. */
const ROW_ACCENTS = ["#7dd3fc", "#fbbf24", "#34d399", "#f472b6", "#a78bfa", "#60a5fa"];

export interface ComposerRun {
    prompt: string;
    presetId?: string;
    brief: string;
    values: ComposerValues;
    /** The dice were thrown. */
    surprised: boolean;
    /** Andy wrote the brief (the proposal, unchanged). With `surprised`, decides the surprise line. */
    proposed: boolean;
}

export interface GeneratorComposerProps {
    config: GeneratorConfig;
    lang: "it" | "en";
    /**
     * Andy's short proposal for a request (Sorprendimi, second step); without it the dice only draw.
     * The second argument is what the request was built from, for a place that asks the server to
     * build it (a kiosk guest sends the drawn values and the seed, never a prompt).
     */
    onPropose?: (prompt: string, request: { values: ComposerValues; seed: string }) => Promise<{ title: string; summary: string } | null>;
    /** Starts what the place starts (a Vibe run, a kiosk run, a save); false keeps the composer open. */
    onSubmit: (run: ComposerRun) => Promise<boolean>;
    onCancel?: () => void;
    cancelLabel?: string;
    /** The button's text when the place names it (a kiosk's call to action); else the generator's. */
    submitLabel?: string;
}

/**
 * GeneratorComposer (docs/specs/KIOSK_MODE.md §12.7, UI_DESIGN_SYSTEM.md): the brief first, then one
 * row of option chips per generator wheel, then the button. Every word and icon comes from the
 * generator, so the same component reads "gioco", "sito" or "presentazione". Sorprendimi draws every
 * row that is not locked, then Andy writes the brief, or improves the text already written.
 */
export function GeneratorComposer({ config, lang, onPropose, onSubmit, onCancel, cancelLabel, submitLabel }: GeneratorComposerProps) {
    const { t } = useTranslation();
    const [values, setValues] = useState<ComposerValues>(() => defaultComposerValues(config));
    const [brief, setBrief] = useState("");
    /** The person's own text, kept while Andy's proposal fills the field. */
    const [mine, setMine] = useState("");
    /** The text Andy wrote, while the field still holds it. */
    const [andyText, setAndyText] = useState<string | null>(null);
    const [surprised, setSurprised] = useState(false);
    const [writing, setWriting] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const proposalSeq = useRef(0);
    const rootRef = useRef<HTMLDivElement>(null);
    const copy = config.copy;

    const choose = (key: string, id: string) => {
        setValues((current) => ({ ...current, [key]: id }));
        setSurprised(false);
    };

    const dice = useCallback(async () => {
        if (writing || submitting) return;
        const seed = andyText !== null && brief === andyText ? mine : brief.trim();
        const next = drawComposerValues(config);
        setMine(seed);
        setValues(next);
        setSurprised(true);
        setError(null);
        if (!onPropose) return;
        const seq = ++proposalSeq.current;
        setWriting(true);
        const proposal = await onPropose(composerProposalPrompt(config, next, seed, lang), { values: next, seed }).catch(() => null);
        if (seq !== proposalSeq.current) return;
        setWriting(false);
        const text = proposal ? proposalAsBrief(proposal.title, proposal.summary) : "";
        if (!text) {
            setError(t("composer.proposalFailed"));
            return;
        }
        setBrief(text);
        setAndyText(text);
    }, [writing, submitting, andyText, brief, mine, config, onPropose, lang, t]);

    const restore = () => {
        proposalSeq.current += 1;
        setWriting(false);
        setBrief(mine);
        setAndyText(null);
    };

    const submit = async () => {
        if (writing || submitting) return;
        setSubmitting(true);
        setError(null);
        const proposed = andyText !== null && brief === andyText;
        const run = generatorRun(config, values, brief, { surprised, proposed });
        const started = await onSubmit({ ...run, brief, values, surprised, proposed }).catch(() => false);
        setSubmitting(false);
        if (!started) setError(t("composer.startFailed"));
    };

    /** ◀ ▶ choose in a row, ▲ ▼ move between rows, Y throws the dice (never while typing). */
    const onRowKey = (event: KeyboardEvent<HTMLDivElement>, rowIndex: number) => {
        const wheel = config.wheels[rowIndex]!;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            if (wheel.locked) return;
            const at = Math.max(0, wheel.options.findIndex((option) => option.id === values[wheel.key]));
            const next = wheel.options[(at + (event.key === "ArrowRight" ? 1 : -1) + wheel.options.length) % wheel.options.length]!;
            choose(wheel.key, next.id);
            requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>(`[data-row="${rowIndex}"][data-option="${next.id}"]`)?.focus());
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const target = rowIndex + (event.key === "ArrowDown" ? 1 : -1);
            if (target < 0) rootRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
            else rootRef.current?.querySelector<HTMLButtonElement>(`[data-row="${Math.min(target, config.wheels.length - 1)}"][aria-checked="true"]`)?.focus();
        }
    };

    const onRootKey = (event: KeyboardEvent<HTMLDivElement>) => {
        const typing = (event.target as HTMLElement).closest("textarea,input");
        if (!typing && (event.key === "y" || event.key === "Y")) {
            event.preventDefault();
            void dice();
        }
    };

    const fromAndy = andyText !== null && brief === andyText;

    return (
        <div ref={rootRef} className="space-y-5" onKeyDown={onRootKey}>
            <section aria-labelledby="composer-brief-title" className="space-y-2">
                <div className="flex items-baseline gap-2">
                    <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center self-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">1</span>
                    <h3 id="composer-brief-title" className="text-sm font-semibold">{t("composer.briefTitle")}</h3>
                    <span className="text-xs text-muted-foreground">{t("composer.briefHint")}</span>
                </div>
                {writing || fromAndy ? (
                    <div className="flex items-center gap-2 text-xs text-primary" role="status">
                        {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                        <span>{writing ? t("composer.writing") : mine ? t("composer.improved") : t("composer.written")}</span>
                        {!writing && mine ? (
                            <Button type="button" variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={restore}>
                                <Undo2 className="h-3 w-3" aria-hidden />{t("composer.restore")}
                            </Button>
                        ) : null}
                    </div>
                ) : null}
                <div className="flex gap-2">
                    <textarea
                        aria-labelledby="composer-brief-title"
                        className={cn(
                            "min-h-[104px] flex-1 resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary",
                            fromAndy && "border-primary bg-primary/10",
                            writing && "opacity-60",
                        )}
                        placeholder={copy?.briefPlaceholder[lang]}
                        value={brief}
                        maxLength={600}
                        onChange={(event) => {
                            setBrief(event.target.value);
                            if (andyText !== null) setAndyText(null);
                        }}
                    />
                    <button
                        type="button"
                        onClick={() => void dice()}
                        disabled={writing || submitting}
                        className="flex w-28 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-border bg-muted/40 text-xs font-semibold hover:border-primary disabled:opacity-50"
                    >
                        <Dices className="h-5 w-5" aria-hidden />
                        {t("composer.surprise")}
                    </button>
                </div>
            </section>

            <section aria-labelledby="composer-features-title" className="space-y-2">
                <div className="flex items-baseline gap-2">
                    <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center self-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">2</span>
                    <h3 id="composer-features-title" className="text-sm font-semibold">{copy?.featuresTitle[lang] ?? t("composer.featuresTitle")}</h3>
                    <span className="text-xs text-muted-foreground">{t("composer.featuresHint")}</span>
                </div>
                <div className="space-y-2">
                    {config.wheels.map((wheel, rowIndex) => {
                        const accent = ROW_ACCENTS[rowIndex % ROW_ACCENTS.length]!;
                        const labelId = `composer-row-${wheel.key}`;
                        return (
                            <div key={wheel.key} className="grid grid-cols-[minmax(0,150px)_1fr] items-center gap-3">
                                <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
                                    <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-secondary text-sm" style={{ color: accent, boxShadow: `inset 0 0 0 1px ${accent}55` }}>{wheel.icon ?? "•"}</span>
                                    <span id={labelId} className="truncate">{wheel.label[lang]}{wheel.locked ? " 🔒" : ""}</span>
                                </div>
                                <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-1.5 p-0.5" onKeyDown={(event) => onRowKey(event, rowIndex)}>
                                    {wheel.options.map((option) => {
                                        const on = values[wheel.key] === option.id;
                                        const locked = Boolean(wheel.locked) && !on;
                                        if (locked) return null;
                                        return (
                                            <button
                                                key={option.id}
                                                type="button"
                                                role="radio"
                                                aria-checked={on}
                                                tabIndex={on ? 0 : -1}
                                                data-row={rowIndex}
                                                data-option={option.id}
                                                disabled={Boolean(wheel.locked)}
                                                onClick={() => choose(wheel.key, option.id)}
                                                className={cn(
                                                    "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-sm transition-colors",
                                                    on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-primary",
                                                )}
                                            >
                                                {option.icon ? <span aria-hidden className="text-base">{option.icon}</span> : null}
                                                {option.label[lang]}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </section>

            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

            <div className="flex items-center gap-2">
                <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">{t("composer.keys")}</span>
                {onCancel ? <Button type="button" variant="ghost" onClick={onCancel} disabled={submitting}>{cancelLabel ?? t("composer.cancel")}</Button> : null}
                <Button type="button" onClick={() => void submit()} disabled={writing || submitting}>
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                    {submitLabel || (copy?.cta[lang] ?? t("composer.create"))}
                </Button>
            </div>
        </div>
    );
}

export interface GeneratorComposerDialogProps extends Omit<GeneratorComposerProps, "onCancel"> {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** The composer as a popup: Vibe, the kiosk's Libreria view. Closing discards the draft. */
export function GeneratorComposerDialog({ open, onOpenChange, ...props }: GeneratorComposerDialogProps) {
    const { t } = useTranslation();
    const { config, lang } = props;
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
                <div className="flex items-center gap-3 pr-8">
                    <span aria-hidden className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-lg">{config.icon ?? "✨"}</span>
                    <DialogTitle>{config.copy?.title[lang] ?? t("composer.create")}</DialogTitle>
                </div>
                <DialogDescription className="sr-only">{t("composer.description")}</DialogDescription>
                {open ? <GeneratorComposer {...props} onCancel={() => onOpenChange(false)} /> : null}
            </DialogContent>
        </Dialog>
    );
}
