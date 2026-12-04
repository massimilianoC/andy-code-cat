/** Frames of one typewriter page in AndySprite (5 lines × 6 frames) and the typing frame time. */
export const TYPING_PAGE_FRAMES = 30;
export const TYPING_FRAME_MS = 110;
/** Andy types at least this many pages for every run, even a quick one, before going back to idle. */
export const MIN_TYPING_PAGES = 4;

/** How long Andy must keep typing after the run stopped, given when he started typing. */
export function typingHoldMs(startedAt: number, now: number, minPages = MIN_TYPING_PAGES): number {
    return Math.max(0, minPages * TYPING_PAGE_FRAMES * TYPING_FRAME_MS - (now - startedAt));
}
