"use client";

/**
 * The Arcade's reels (docs/specs/KIOSK_MODE.md §12.7): one slot-machine reel per wheel of a
 * generator, plus an optional model reel. Every label and option comes from the generator, so the
 * Arcade (ARCADE_GENERATOR or its default kiosk's copy) and a kiosk's Arcade view (the kiosk's
 * generator) turn the same reels. Presentation only: the positions and turns are the caller's.
 */

import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { GeneratorConfig } from "@andy-code-cat/contracts";
import { arcadeOptionIcon } from "@/lib/arcade/library";
import css from "./ArcadeLibrary.module.css";

export interface ArcadeReelsModel {
    /** How many options the model reel has (at least one: Automatico). */
    count: number;
    index: number;
    label: (index: number) => string;
}

export interface ArcadeReelsProps {
    generator: GeneratorConfig;
    lang: "it" | "en";
    /** The option index each wheel shows (while spinning, the spin's frame). */
    positions: readonly number[];
    /** The focused reel, when the composer has the controller. */
    focus: number | null;
    /** The model reel after the generator's wheels; none without it (a kiosk never offers one). */
    model?: ArcadeReelsModel;
    onTurn: (index: number, delta: number) => void;
    onFocusReel: (index: number) => void;
}

/** The reel's current option index for a value (the first option for an unknown one). */
export function reelPosition(generator: GeneratorConfig, index: number, values: Readonly<Record<string, string>>): number {
    const wheel = generator.wheels[index];
    if (!wheel) return 0;
    return Math.max(0, wheel.options.findIndex((option) => option.id === values[wheel.key]));
}

export function ArcadeReels({ generator, lang, positions, focus, model, onTurn, onFocusReel }: ArcadeReelsProps) {
    const { t } = useTranslation();
    const drag = useRef<number | null>(null);
    const modelIndex = generator.wheels.length;
    const count = model ? modelIndex + 1 : modelIndex;

    return (
        <div className={css.reels}>
            {Array.from({ length: count }, (_, index) => {
                const isModel = index === modelIndex;
                const wheel = generator.wheels[index];
                const options = isModel ? Math.max(1, model!.count) : wheel!.options.length;
                const at = isModel ? model!.index : positions[index] ?? 0;
                const item = (offset: number) => {
                    const position = ((at + offset) % options + options) % options;
                    if (isModel) return { icon: position === 0 ? "✨" : "🧠", name: model!.label(position) };
                    const option = wheel!.options[position]!;
                    return { icon: option.icon ?? arcadeOptionIcon(option.id), name: option.label[lang] };
                };
                const focused = focus === index;
                return (
                    <div key={index} data-reels className={`${css.reel} ${isModel ? css.reelModel : ""} ${focused ? css.reelFocus : ""}`}
                        onWheel={(event) => { event.stopPropagation(); onTurn(index, Math.sign(event.deltaY)); }}
                        onPointerDown={(event) => { drag.current = event.clientY; }}
                        onPointerUp={(event) => {
                            if (drag.current === null) return;
                            const dy = event.clientY - drag.current;
                            drag.current = null;
                            if (Math.abs(dy) > 18) onTurn(index, dy < 0 ? 1 : -1);
                        }}>
                        <span className={css.reelLabel}>{isModel ? t("arcade.wheel.model") : `${wheel!.label[lang]}${wheel!.locked ? " 🔒" : ""}`}</span>
                        <button type="button" className={css.reelArrow} onClick={() => onTurn(index, -1)} aria-label="previous">▲</button>
                        <div className={css.reelWin} onClick={() => onFocusReel(index)}>
                            {[-1, 0, 1].map((offset) => {
                                const shown = item(offset);
                                return (
                                    <div key={offset === 0 ? `c${at}` : offset} className={`${css.reelItem} ${offset === 0 ? css.reelCur : ""}`} title={shown.name}>
                                        <span>{shown.icon}</span><span>{shown.name}</span>
                                    </div>
                                );
                            })}
                        </div>
                        <button type="button" className={css.reelArrow} onClick={() => onTurn(index, 1)} aria-label="next">▼</button>
                    </div>
                );
            })}
        </div>
    );
}
