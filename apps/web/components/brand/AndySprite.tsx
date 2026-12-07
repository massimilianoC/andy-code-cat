"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TYPING_FRAME_MS, typingHoldMs } from "@/lib/andy/andyTiming";

/**
 * Andy, the 8-bit cat of the home (UI_DESIGN_SYSTEM.md §5 AndySprite). Drawn in code as a stand-in
 * until the final PNG sprite sheet exists (§9): "idle" sits, blinks, swishes the tail and licks a
 * paw; "typing" types on a typewriter while a generation runs. The pixel palette is brand art
 * (docs/brand/andy.jpg), not UI colour, which is why it lives here and not in the theme tokens.
 * The README's docs/brand/andy.gif is rendered from this draw(): after changing the frames, run
 * `node scripts/make-andy-gif.mjs apps/web/components/brand/AndySprite.tsx docs/brand/andy.gif`.
 */

const PALETTE: Record<string, string> = {
    O: "#1b1b2a", F: "#f39a2e", D: "#d0601c", W: "#f6ead0", P: "#f78fb3", GE: "#6b6b73", T: "#14b8a6",
    T2: "#0d9488", GP: "#5b5b63", E: "#1b1b2a", G: "#a9a9c0", TB: "#4c566a", TT: "#6b7489", K: "#d8dee9",
    PA: "#ffffff", L: "#8a90ab", WH: "#ffffff",
};

type Frame = { eyes: "open" | "closed" | "down"; tail: number; pawAt?: [number, number]; tongue?: boolean };

const IDLE: Frame[] = [
    { eyes: "open", tail: 0 }, { eyes: "open", tail: 1 }, { eyes: "open", tail: 2 }, { eyes: "open", tail: 1 },
    { eyes: "closed", tail: 0 }, { eyes: "open", tail: 0 },
    { eyes: "open", tail: 1, pawAt: [25, 27] },
    { eyes: "closed", tail: 2, pawAt: [22, 20] }, { eyes: "closed", tail: 2, pawAt: [22, 19], tongue: true },
    { eyes: "closed", tail: 1, pawAt: [22, 20] }, { eyes: "closed", tail: 1, pawAt: [22, 19], tongue: true },
    { eyes: "closed", tail: 0, pawAt: [22, 20] }, { eyes: "closed", tail: 0, pawAt: [22, 19], tongue: true },
    { eyes: "open", tail: 1, pawAt: [25, 27] },
    { eyes: "open", tail: 2 }, { eyes: "open", tail: 1 },
];

const W = 48;
const H = 40;

function draw(ctx: CanvasRenderingContext2D, scale: number, state: "idle" | "typing", t: number) {
    const px = (x: number, y: number, w: number, h: number, c: string) => {
        ctx.fillStyle = PALETTE[c] ?? c;
        ctx.fillRect(x * scale, y * scale, w * scale, h * scale);
    };
    const paw = (x: number, y: number) => {
        px(x - 1, y - 1, 6, 5, "O"); px(x, y, 4, 3, "GP"); px(x + 1, y + 2, 1, 1, "P"); px(x + 3, y + 2, 1, 1, "P");
    };
    const ear = (xL: number, mirror: boolean) => {
        for (let r = 0; r < 5; r++) {
            const w = r + 2;
            const x = mirror ? xL - w + 1 : xL;
            px(x, 4 + r, w, 1, "O");
            if (r >= 2) px(x + 1, 4 + r, w - 2, 1, r >= 3 ? "GE" : "F");
        }
    };
    const cat = (f: Frame, paws: boolean) => {
        px(10, 29, 8, 3, "O"); px(11, 30, 6, 1, "F"); px(13, 30, 1, 1, "D");
        px(9, 22 + f.tail, 3, 9 - f.tail, "O"); px(10, 23 + f.tail, 1, 7 - f.tail, "F");
        px(10, 23 + f.tail, 1, 1, "D"); px(10, 26 + f.tail, 1, 1, "D");
        px(15, 22, 18, 14, "O"); px(16, 23, 16, 12, "F"); px(20, 24, 8, 11, "W");
        px(16, 26, 2, 1, "D"); px(16, 29, 2, 1, "D"); px(30, 26, 2, 1, "D"); px(30, 29, 2, 1, "D");
        px(15, 36, 18, 1, "O"); px(15, 35, 5, 1, "GP"); px(28, 35, 5, 1, "GP");
        ear(14, false); ear(34, true);
        px(13, 8, 22, 15, "O"); px(14, 9, 20, 13, "F");
        [[13, 8], [34, 8], [13, 22], [34, 22]].forEach(([x, y]) => ctx.clearRect(x * scale, y * scale, scale, scale));
        px(14, 9, 1, 1, "O"); px(33, 9, 1, 1, "O"); px(14, 21, 1, 1, "O"); px(33, 21, 1, 1, "O");
        px(21, 9, 1, 3, "D"); px(23, 9, 2, 3, "D"); px(26, 9, 1, 3, "D"); px(20, 12, 1, 1, "D"); px(27, 12, 1, 1, "D");
        px(18, 16, 12, 5, "W");
        px(19, 22, 10, 2, "T"); px(21, 24, 6, 1, "T"); px(22, 25, 4, 1, "T2"); px(23, 26, 2, 1, "T2");
        if (f.eyes === "open") {
            px(17, 13, 4, 2, "WH"); px(27, 13, 4, 2, "WH"); px(19, 13, 2, 2, "E"); px(27, 13, 2, 2, "E");
            px(17, 12, 4, 1, "O"); px(27, 12, 4, 1, "O");
        } else if (f.eyes === "closed") {
            px(18, 14, 3, 1, "E"); px(27, 14, 3, 1, "E"); px(17, 13, 1, 1, "E"); px(30, 13, 1, 1, "E");
        } else {
            px(17, 14, 4, 1, "WH"); px(27, 14, 4, 1, "WH"); px(19, 14, 2, 1, "E"); px(28, 14, 2, 1, "E");
            px(17, 13, 4, 1, "O"); px(27, 13, 4, 1, "O");
        }
        px(23, 16, 2, 1, "P"); px(22, 18, 1, 1, "O"); px(25, 18, 1, 1, "O"); px(23, 17, 2, 1, "O");
        px(9, 16, 5, 1, "G"); px(9, 18, 5, 1, "G"); px(34, 16, 5, 1, "G"); px(34, 18, 5, 1, "G");
        if (f.tongue) px(23, 19, 2, 2, "P");
        if (paws) { paw(19, 33); paw(25, 33); }
        if (f.pawAt) paw(f.pawAt[0], f.pawAt[1]);
    };

    ctx.clearRect(0, 0, W * scale, H * scale);
    if (state === "idle") {
        const f = IDLE[t % IDLE.length];
        cat(f, !f.pawAt);
        if (f.pawAt) paw(19, 33);
        return;
    }
    cat({ eyes: "down", tail: t % 3 }, false);
    px(16, 20, 16, 9, "O"); px(17, 21, 14, 8, "PA");
    const lines = Math.floor(t / 6) % 5;
    for (let i = 0; i < lines; i++) px(18, 22 + i * 2, i === lines - 1 ? 4 + (t % 6) * 1.5 : 11, 1, "L");
    px(8, 27, 32, 3, "O"); px(9, 28, 30, 1, "TT");
    px(7, 30, 34, 10, "O"); px(8, 31, 32, 8, "TB");
    for (let k = 0; k < 7; k++) { px(10 + k * 4, 32, 3, 2, "K"); px(12 + k * 4, 35, 3, 2, "K"); }
    const up = t % 2 === 0;
    paw(13, up ? 27 : 29); paw(30, up ? 29 : 27);
}

export function AndySprite({ state = "idle", scale = 3, className }: { state?: "idle" | "typing"; scale?: number; className?: string }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const { t: tr } = useTranslation();
    // What Andy shows: he starts typing with the run and, when it ends, finishes at least four
    // pages (owner, 2026-12-04) before going back to licking his paw.
    const [shown, setShown] = useState<"idle" | "typing">(state);
    const typingSince = useRef<number | null>(state === "typing" ? Date.now() : null);
    useEffect(() => {
        if (state === "typing") {
            if (typingSince.current === null) typingSince.current = Date.now();
            setShown("typing");
            return;
        }
        if (typingSince.current === null) { setShown("idle"); return; }
        const timer = window.setTimeout(() => {
            typingSince.current = null;
            setShown("idle");
        }, typingHoldMs(typingSince.current, Date.now()));
        return () => window.clearTimeout(timer);
    }, [state]);

    useEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        ctx.imageSmoothingEnabled = false;
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        let t = 0;
        draw(ctx, scale, shown, t);
        if (reduced) return;
        const timer = window.setInterval(() => draw(ctx, scale, shown, ++t), shown === "typing" ? TYPING_FRAME_MS : 140);
        return () => window.clearInterval(timer);
    }, [shown, scale]);

    return (
        <canvas
            ref={ref}
            width={W * scale}
            height={H * scale}
            className={className}
            role="img"
            aria-label={shown === "typing" ? tr("shell.andy.working") : tr("shell.andy.idle")}
        />
    );
}
