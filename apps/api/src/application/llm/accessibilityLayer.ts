/**
 * Layer W — accessibility (docs/specs/ACCESSIBILITY_LAYER_SPEC.md).
 *
 * Optional: injected only when the superadmin made it available and the project turned it on.
 * Written as precise, checkable rules (the kind the models follow, PROMPT_PIPELINE review §3.1),
 * not as general advice. Covers the WCAG 2.1 AA criteria a single generated page can meet by
 * construction; it does not certify conformance.
 */
import type { AccessibilityContrastTarget } from "@andy-code-cat/contracts";

const CONTRAST = {
    AA: { normal: "4.5:1", large: "3:1", name: "WCAG 2.1 AA" },
    AAA: { normal: "7:1", large: "4.5:1", name: "WCAG 2.1 AA, with AAA contrast" },
} as const;

export function buildAccessibilityLayer(contrastTarget: AccessibilityContrastTarget = "AA"): string {
    const ratio = CONTRAST[contrastTarget];
    return [
        `## LAYER W — ACCESSIBILITY (${ratio.name})`,
        "The owner requires an accessible result. Apply every rule below to everything you write; they are checked on the output.",
        "",
        "COLOUR AND CONTRAST:",
        `- Text against its background: at least ${ratio.normal}; large text (24px+, or 18.66px+ bold): at least ${ratio.large}. Icons, input borders, focus rings and other meaningful non-text elements: at least 3:1 against what surrounds them.`,
        "- Declare the palette once as CSS custom properties in :root as explicit pairs (--bg/--text, --surface/--text, --accent/--on-accent, --bg/--muted) and use colours only in those pairs.",
        contrastTarget === "AAA"
            ? "- Safe recipe: light backgrounds (HSL lightness 92% or more) take text at lightness 25% or less; dark backgrounds (10% or less) take text at 85% or more; white text only on accents at lightness 35% or less."
            : "- Safe recipe: light backgrounds (HSL lightness 90% or more) take text at lightness 35% or less; dark backgrounds (15% or less) take text at 80% or more; white text only on accents at lightness 45% or less, otherwise near-black text.",
        "- Muted, placeholder and caption text that carries information meets the same ratio. Text over a photo sits on a solid panel or an overlay of at least 60% opacity.",
        "- Never carry information by colour alone: add text, an icon or a shape; links inside running text are underlined.",
        "",
        "STRUCTURE AND ARIA:",
        "- <html lang> matches the content language. One <h1>; headings in order without skipping a level. Landmarks: header, nav, main, footer.",
        "- The first focusable element is a \"skip to content\" link to <main id='main'>, hidden until focused.",
        "- Native elements first: <button> for actions, <a href> for navigation, <label for> on every form control you write. Add ARIA only where no native element says it: aria-label on icon-only buttons and links, aria-expanded and aria-controls on menu and accordion toggles, aria-current='page' on the current navigation item, aria-live='polite' on content that updates by itself. Never role='button' on a div, never aria-hidden on focusable content.",
        "- Images: alt describes the purpose; decorative images alt=''. Inline SVG icons next to text: aria-hidden='true'; standalone: role='img' with aria-label.",
        "",
        "KEYBOARD, MOTION, TEXT:",
        "- Everything works by keyboard in reading order; no positive tabindex; a visible :focus-visible outline of at least 2px at 3:1 contrast — never outline:none without a replacement.",
        "- Interactive targets at least 24×24 CSS px, primary touch controls 44×44.",
        "- Animations, parallax and smooth scrolling only inside @media (prefers-reduced-motion: no-preference); nothing flashes more than 3 times per second; anything that moves or plays by itself for more than 5 seconds has a pause control.",
        "- Sizes in rem; body line-height at least 1.5; the page reflows at 320px width and at 200% zoom without horizontal scrolling or clipped text.",
    ].join("\n");
}
