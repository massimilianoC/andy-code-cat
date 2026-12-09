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
const ROW_ACCENTS = [
    "text-section-info ring-section-info/35",
    "text-section-brief ring-section-brief/35",
    "text-section-data ring-section-data/35",
    "text-section-arcade ring-section-arcade/35",
    "text-section-record ring-section-record/35",
    "text-section-analytics ring-section-analytics/35",
];

/**
 * The composer's classes on the dark theme (UI_DESIGN_SYSTEM.md §4.1). Tailwind's preflight is off
 * (tailwind.config.ts), so a form control keeps the browser's own colours unless it names a token:
 * the brief Andy wrote read as dark text on the dark field. Every control states its text, border
 * style and placeholder; hints use `muted-strong` (at least 4.5:1 on the dialog's card), Andy's
 * status line `accent` (the primary hue at text contrast).
 */
export const COMPOSER_CLASSES = {
    hint: "text-xs text-muted-strong",
    status: "flex items-center gap-2 text-xs text-accent",
    brief: "min-h-[104px] flex-1 resize-y rounded-lg border border-solid border-border-strong bg-background px-3 py-2 font-sans text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary",
    briefFromAndy: "border-primary bg-primary/10",
    briefWriting: "text-muted-strong",
    dice: "h-auto w-28 shrink-0 flex-col gap-1 whitespace-normal rounded-lg border-border-strong bg-muted/40 text-xs font-semibold hover:border-primary",
    chip: "h-9 shrink-0 gap-1.5 rounded-lg px-3 font-normal",
    chipOff: "border-border-strong bg-background text-foreground hover:border-primary hover:bg-secondary",
    chipOn: "border border-solid border-primary bg-primary text-primary-foreground hover:bg-primary disabled:opacity-100",
    rowLabel: "truncate text-foreground",
    rowIcon: "grid h-6 w-6 shrink-0 place-items-center rounded-md bg-secondary text-sm ring-1 ring-inset",
} as const;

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
                    <span className={COMPOSER_CLASSES.hint}>{t("composer.briefHint")}</span>
                </div>
                {writing || fromAndy ? (
                    <div className={COMPOSER_CLASSES.status} role="status">
                        {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                        <span>{writing ? t("composer.writing") : mine ? t("composer.improved") : t("composer.written")}</span>
                        {!writing && mine ? (
                            <Button type="button" variant="ghost" size="xs" className="ml-auto text-muted-strong" onClick={restore}>
                                <Undo2 className="h-3 w-3" aria-hidden />{t("composer.restore")}
                            </Button>
                        ) : null}
                    </div>
                ) : null}
                <div className="flex gap-2">
                    <textarea
                        aria-labelledby="composer-brief-title"
                        aria-busy={writing}
                        className={cn(
                            COMPOSER_CLASSES.brief,
                            fromAndy && COMPOSER_CLASSES.briefFromAndy,
                            writing && COMPOSER_CLASSES.briefWriting,
                        )}
                        placeholder={copy?.briefPlaceholder[lang]}
                        value={brief}
                        maxLength={600}
                        onChange={(event) => {
                            setBrief(event.target.value);
                            if (andyText !== null) setAndyText(null);
                        }}
                    />
                    <Button type="button" variant="outline" onClick={() => void dice()} disabled={writing || submitting} className={COMPOSER_CLASSES.dice}>
                        <Dices className="h-5 w-5" aria-hidden />
                        {t("composer.surprise")}
                    </Button>
                </div>
            </section>

            <section aria-labelledby="composer-features-title" className="space-y-2">
                <div className="flex items-baseline gap-2">
                    <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center self-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">2</span>
                    <h3 id="composer-features-title" className="text-sm font-semibold">{copy?.featuresTitle[lang] ?? t("composer.featuresTitle")}</h3>
                    <span className={COMPOSER_CLASSES.hint}>{t("composer.featuresHint")}</span>
                </div>
                <div className="space-y-2">
                    {config.wheels.map((wheel, rowIndex) => {
                        const accent = ROW_ACCENTS[rowIndex % ROW_ACCENTS.length]!;
                        const labelId = `composer-row-${wheel.key}`;
                        return (
                            <div key={wheel.key} className="grid grid-cols-[minmax(0,150px)_1fr] items-center gap-3">
                                <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
                                    <span aria-hidden className={cn(COMPOSER_CLASSES.rowIcon, accent)}>{wheel.icon ?? "•"}</span>
                                    <span id={labelId} className={COMPOSER_CLASSES.rowLabel}>{wheel.label[lang]}{wheel.locked ? " 🔒" : ""}</span>
                                </div>
                                <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-1.5 p-0.5" onKeyDown={(event) => onRowKey(event, rowIndex)}>
                                    {wheel.options.map((option) => {
                                        const on = values[wheel.key] === option.id;
                                        const locked = Boolean(wheel.locked) && !on;
                                        if (locked) return null;
                                        return (
                                            <Button
                                                key={option.id}
                                                type="button"
                                                variant={on ? "default" : "outline"}
                                                role="radio"
                                                aria-checked={on}
                                                tabIndex={on ? 0 : -1}
                                                data-row={rowIndex}
                                                data-option={option.id}
                                                disabled={Boolean(wheel.locked)}
                                                onClick={() => choose(wheel.key, option.id)}
                                                className={cn(COMPOSER_CLASSES.chip, on ? COMPOSER_CLASSES.chipOn : COMPOSER_CLASSES.chipOff)}
                                            >
                                                {option.icon ? <span aria-hidden className="text-base">{option.icon}</span> : null}
                                                {option.label[lang]}
                                            </Button>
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
                <span className={cn("mr-auto hidden sm:inline", COMPOSER_CLASSES.hint)}>{t("composer.keys")}</span>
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
            <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto border-border-strong text-foreground">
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
