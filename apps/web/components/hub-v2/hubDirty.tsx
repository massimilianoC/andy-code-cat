"use client";

/**
 * Unsaved-input guard of the Project Hub (UI_DESIGN_SYSTEM.md §7 "Dismissing overlays"): a section
 * that holds editable input reports it with `useHubDirty`; the hub dialog asks before closing or
 * switching section while anything is unsaved. Without a provider (classic layout, or the same
 * component used elsewhere) the hooks do nothing.
 */
import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";

/** Saves the section's input; resolves true when saved. */
export type HubSave = () => Promise<boolean>;

interface HubDirtyApi {
    report: (key: string, entry: { save?: HubSave } | null) => void;
    /** Runs `action` at once when nothing is unsaved, otherwise asks first. */
    guard: (action: () => void) => void;
}

const HubDirtyContext = createContext<HubDirtyApi | null>(null);

export const HubDirtyProvider = HubDirtyContext.Provider;

/** True inside a guarded hub (the new interface's sidebar layout). */
export function useHubGuardActive(): boolean {
    return useContext(HubDirtyContext) !== null;
}

/**
 * Reports a section's unsaved input. `save`, when given, lets the guard offer "Salva": pass it only
 * while the input can actually be saved from there (valid, nothing else to choose).
 */
export function useHubDirty(dirty: boolean, save?: HubSave): void {
    const api = useContext(HubDirtyContext);
    const key = useId();
    const saveRef = useRef(save);
    saveRef.current = save;
    const canSave = Boolean(save);
    useEffect(() => {
        if (!api) return;
        api.report(key, dirty ? { save: canSave ? () => (saveRef.current ? saveRef.current() : Promise.resolve(false)) : undefined } : null);
    }, [api, key, dirty, canSave]);
    useEffect(() => () => api?.report(key, null), [api, key]);
}

/**
 * Wraps a dismiss of an inner overlay (record editor, collection editor) so that, inside a guarded
 * hub, a dismiss with unsaved input asks first. Outside the hub it returns `close` unchanged.
 */
export function useHubGuardedClose(close: () => void): () => void {
    const api = useContext(HubDirtyContext);
    return useCallback(() => (api ? api.guard(close) : close()), [api, close]);
}

export interface HubDirtyState {
    api: HubDirtyApi;
    dirty: boolean;
    /** Every unsaved section can save from the guard. */
    canSave: boolean;
    saveAll: () => Promise<boolean>;
    /** The action waiting for an answer, if the guard is asking. */
    pending: (() => void) | null;
    resolve: (answer: "leave" | "stay") => void;
}

/** The registry, owned by the hub dialog. */
export function useHubDirtyRegistry(): HubDirtyState {
    const [entries, setEntries] = useState<Record<string, { save?: HubSave }>>({});
    const [pending, setPending] = useState<(() => void) | null>(null);
    const entriesRef = useRef(entries);
    entriesRef.current = entries;

    const report = useCallback((key: string, entry: { save?: HubSave } | null) => {
        setEntries((current) => {
            if (!entry) {
                if (!(key in current)) return current;
                const { [key]: _removed, ...rest } = current;
                return rest;
            }
            return { ...current, [key]: entry };
        });
    }, []);

    const guard = useCallback((action: () => void) => {
        if (Object.keys(entriesRef.current).length === 0) action();
        else setPending(() => action);
    }, []);

    const api = useMemo(() => ({ report, guard }), [report, guard]);
    const list = Object.values(entries);
    const saveAll = useCallback(async () => {
        const results = await Promise.all(Object.values(entriesRef.current).map((entry) => (entry.save ? entry.save() : Promise.resolve(false))));
        return results.every(Boolean);
    }, []);

    const resolve = useCallback((answer: "leave" | "stay") => {
        const action = pending;
        setPending(null);
        if (answer === "leave" && action) action();
    }, [pending]);

    return {
        api,
        dirty: list.length > 0,
        canSave: list.length > 0 && list.every((entry) => Boolean(entry.save)),
        saveAll,
        pending,
        resolve,
    };
}

export function HubDirtyScope({ state, children }: { state: HubDirtyState; children: React.ReactNode }) {
    return <HubDirtyProvider value={state.api}>{children}</HubDirtyProvider>;
}
