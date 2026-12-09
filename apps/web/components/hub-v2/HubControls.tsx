"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useHubDirty } from "./hubDirty";

/**
 * Settings controls of the Hub's panels (UI_DESIGN_SYSTEM.md §5 SettingsGroup / SettingsRow,
 * SegmentedControl): a titled group, rows with the label on the left and the control on the right,
 * a switch, a segmented choice, choice cards, and a text setting that saves on demand and tells the
 * Hub's unsaved-input guard while it holds a change. Built for the Kiosk Hub, for every Hub panel.
 */

export function HubSettingsGroup({ title, hint, actions, children }: { title: string; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <header className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1 first:mt-0">
                <h3 className="m-0 text-title-sm font-semibold">{title}</h3>
                {hint ? <span className="text-label text-faint">{hint}</span> : null}
                {actions ? <div className="ml-auto flex items-center gap-1.5">{actions}</div> : null}
            </header>
            {children}
        </section>
    );
}

/** A box of rows, divided by 1 px lines. */
export function HubSettingsRows({ children }: { children: ReactNode }) {
    return <div className="flex flex-col divide-y divide-solid divide-border overflow-hidden rounded-lg border border-solid border-border-strong bg-card">{children}</div>;
}

export function HubSettingRow({ label, hint, htmlFor, children }: { label: ReactNode; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-[12rem] flex-1">
                {htmlFor ? <Label htmlFor={htmlFor} className="text-body font-medium">{label}</Label> : <div className="text-body font-medium">{label}</div>}
                {hint ? <div className="text-label text-faint">{hint}</div> : null}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
        </div>
    );
}

export function HubSwitch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
    return (
        <Button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            title={label}
            variant="ghost"
            disabled={disabled}
            className={cn("relative h-6 w-11 shrink-0 rounded-full p-0 transition-colors", checked ? "bg-primary hover:bg-primary/90" : "bg-surface-3 hover:bg-surface-3")}
            onClick={() => onChange(!checked)}
        >
            <span className={cn("absolute top-1 h-4 w-4 rounded-full bg-foreground transition-all", checked ? "left-6" : "left-1")} />
        </Button>
    );
}

export interface HubChoice<T extends string> {
    value: T;
    label: ReactNode;
    hint?: ReactNode;
}

/** 2–5 mutually exclusive options, compact (a radio group). */
export function HubSegmented<T extends string>({ value, options, onChange, label, disabled }: { value: T; options: Array<HubChoice<T>>; onChange: (next: T) => void; label: string; disabled?: boolean }) {
    return (
        <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-md border border-solid border-border bg-background p-0.5">
            {options.map((option) => (
                <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={value === option.value}
                    size="xs"
                    variant={value === option.value ? "default" : "ghost"}
                    disabled={disabled}
                    className={value === option.value ? "" : "bg-transparent text-muted-strong"}
                    onClick={() => onChange(option.value)}
                >
                    {option.label}
                </Button>
            ))}
        </div>
    );
}

/** The same choice as larger cards with a description (a view, an access mode). */
export function HubChoiceCards<T extends string>({ value, options, onChange, label }: { value: T | null; options: Array<HubChoice<T>>; onChange: (next: T) => void; label: string }) {
    return (
        <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-2">
            {options.map((option) => (
                <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={value === option.value}
                    variant="ghost"
                    className={cn(
                        "flex h-auto flex-col items-start gap-1 whitespace-normal rounded-lg border border-solid p-3 text-left font-normal",
                        value === option.value ? "border-primary bg-primary/10 hover:bg-primary/15" : "border-border-strong bg-card hover:bg-surface-2",
                    )}
                    onClick={() => onChange(option.value)}
                >
                    <span className="text-body font-semibold text-foreground">{option.label}</span>
                    {option.hint ? <span className="text-label text-muted-strong">{option.hint}</span> : null}
                </Button>
            ))}
        </div>
    );
}

/**
 * A text or number setting with its own "Salva": the draft follows the stored value until edited,
 * Enter saves, and an unsaved draft is reported to the Hub's guard (asked before closing).
 */
export function HubTextSetting({
    id, value, onSave, placeholder, maxLength, type = "text", min, max, step, prefix, normalize, className,
}: {
    id: string;
    value: string;
    /** Resolves true when saved. */
    onSave: (value: string) => Promise<boolean>;
    placeholder?: string;
    maxLength?: number;
    type?: "text" | "number";
    min?: number;
    max?: number;
    step?: number;
    prefix?: ReactNode;
    normalize?: (value: string) => string;
    className?: string;
}) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState(value);
    const [saving, setSaving] = useState(false);
    useEffect(() => { setDraft(value); }, [value]);
    const dirty = draft !== value;
    const save = async (): Promise<boolean> => {
        setSaving(true);
        try {
            return await onSave(draft);
        } finally {
            setSaving(false);
        }
    };
    useHubDirty(dirty, save);
    return (
        <form
            className="flex items-center gap-1.5"
            onSubmit={(event) => {
                event.preventDefault();
                if (dirty) void save();
            }}
        >
            {prefix ? <span className="text-label text-faint">{prefix}</span> : null}
            <Input
                id={id}
                type={type}
                value={draft}
                min={min}
                max={max}
                step={step}
                maxLength={maxLength}
                placeholder={placeholder}
                className={cn("h-8", className ?? (type === "number" ? "w-24" : "w-56"))}
                onChange={(event) => setDraft(normalize ? normalize(event.target.value) : event.target.value)}
            />
            {dirty ? (
                <Button type="submit" size="xs" disabled={saving}>{t("kioskHub.controls.save")}</Button>
            ) : null}
        </form>
    );
}
