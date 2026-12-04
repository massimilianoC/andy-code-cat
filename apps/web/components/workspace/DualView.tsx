"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

interface DualViewProps {
    leftPane: React.ReactNode;
    rightPane: React.ReactNode;
    defaultSplit?: number;
    className?: string;
    /**
     * "horizontal" (default): panes side by side, split kept in a cookie. "vertical": first pane on
     * top, second below as a drawer (new workspace "Sotto"), split kept in localStorage.
     */
    orientation?: "horizontal" | "vertical";
}

const SPLIT_COOKIE = "andy-code-cat_dual_split";
const VERTICAL_SPLIT_KEY = "andy.workspace.codeDrawerSplit.v1";

function readVerticalSplit(): number | undefined {
    try {
        const saved = Number(window.localStorage.getItem(VERTICAL_SPLIT_KEY));
        return saved >= 20 && saved <= 80 ? saved : undefined;
    } catch {
        return undefined;
    }
}

function writeVerticalSplit(value: number) {
    try {
        window.localStorage.setItem(VERTICAL_SPLIT_KEY, String(Math.round(value)));
    } catch {
        /* storage unavailable: the split lasts for this page only */
    }
}

function getCookie(name: string): string | undefined {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/([.$?*|{}()[\]\\/+^])/g, "\\$1") + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : undefined;
}

function setCookie(name: string, value: string, days = 365) {
    const expires = new Date(Date.now() + days * 864e5).toUTCString();
    document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/`;
}

export function DualView({ leftPane, rightPane, defaultSplit = 50, className, orientation = "horizontal" }: DualViewProps) {
    if (orientation === "vertical") {
        return <VerticalDualView topPane={leftPane} bottomPane={rightPane} defaultSplit={defaultSplit} className={className} />;
    }
    return <HorizontalDualView leftPane={leftPane} rightPane={rightPane} defaultSplit={defaultSplit} className={className} />;
}

function HorizontalDualView({ leftPane, rightPane, defaultSplit = 50, className }: DualViewProps) {
    const [split, setSplit] = useState(defaultSplit);
    const [isDragging, setIsDragging] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const saved = Number(getCookie(SPLIT_COOKIE));
        if (!Number.isNaN(saved) && saved >= 20 && saved <= 80) {
            setSplit(saved);
        }
    }, []);

    const onMouseMove = useCallback(
        (e: MouseEvent) => {
            if (!isDragging || !containerRef.current) return;
            const rect = containerRef.current.getBoundingClientRect();
            const pct = ((e.clientX - rect.left) / rect.width) * 100;
            const clamped = Math.max(20, Math.min(80, pct));
            setSplit(clamped);
        },
        [isDragging]
    );

    const onMouseUp = useCallback(() => {
        if (!isDragging) return;
        setIsDragging(false);
        setCookie(SPLIT_COOKIE, String(Math.round(split)));
    }, [isDragging, split]);

    useEffect(() => {
        if (!isDragging) return;
        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
        return () => {
            window.removeEventListener("mousemove", onMouseMove);
            window.removeEventListener("mouseup", onMouseUp);
        };
    }, [isDragging, onMouseMove, onMouseUp]);

    return (
        <div ref={containerRef} className={cn("flex w-full h-full relative", className)}>
            <div className="overflow-auto" style={{ width: `${split}%` }}>
                {leftPane}
            </div>
            <div
                className="w-1.5 cursor-col-resize bg-border hover:bg-primary/40 shrink-0 z-10 transition-colors"
                onMouseDown={() => setIsDragging(true)}
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize panels"
            />
            <div className="overflow-auto min-w-0" style={{ width: `${100 - split - 0.5}%` }}>
                {rightPane}
            </div>
        </div>
    );
}

/**
 * Preview on top, code drawer below, with a draggable (and keyboard-operable) splitter. While
 * dragging, iframes ignore the pointer so the drag does not stall over the preview.
 */
function VerticalDualView({ topPane, bottomPane, defaultSplit = 50, className }: { topPane: React.ReactNode; bottomPane: React.ReactNode; defaultSplit?: number; className?: string }) {
    const { t } = useTranslation();
    const [split, setSplit] = useState(defaultSplit);
    const [isDragging, setIsDragging] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const splitRef = useRef(split);
    splitRef.current = split;

    useEffect(() => {
        const saved = readVerticalSplit();
        if (saved !== undefined) setSplit(saved);
    }, []);

    useEffect(() => {
        if (!isDragging) return;
        const onMove = (e: PointerEvent) => {
            if (!containerRef.current) return;
            const rect = containerRef.current.getBoundingClientRect();
            const pct = ((e.clientY - rect.top) / rect.height) * 100;
            setSplit(Math.max(20, Math.min(80, pct)));
        };
        const onUp = () => {
            setIsDragging(false);
            writeVerticalSplit(splitRef.current);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("blur", onUp);
        return () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("blur", onUp);
        };
    }, [isDragging]);

    const onKeyDown = (e: React.KeyboardEvent) => {
        const step = e.shiftKey ? 10 : 5;
        const next = e.key === "ArrowUp" ? split - step : e.key === "ArrowDown" ? split + step : null;
        if (next === null) return;
        e.preventDefault();
        const clamped = Math.max(20, Math.min(80, next));
        setSplit(clamped);
        writeVerticalSplit(clamped);
    };

    return (
        <div ref={containerRef} className={cn("relative flex h-full w-full flex-col", isDragging && "select-none [&_iframe]:pointer-events-none", className)}>
            <div className="relative min-h-0 overflow-auto" style={{ height: `${split}%` }}>
                {topPane}
            </div>
            <div
                className={cn("h-1.5 shrink-0 cursor-row-resize transition-colors hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none", isDragging ? "bg-primary/40" : "bg-border")}
                onPointerDown={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                }}
                onKeyDown={onKeyDown}
                tabIndex={0}
                role="separator"
                aria-orientation="horizontal"
                aria-valuemin={20}
                aria-valuemax={80}
                aria-valuenow={Math.round(split)}
                aria-label={t("workspaceV2.frame.codeSplitter")}
                title={t("workspaceV2.frame.codeSplitter")}
            />
            <div data-code-drawer className="min-h-0 flex-1 overflow-auto">
                {bottomPane}
            </div>
        </div>
    );
}
