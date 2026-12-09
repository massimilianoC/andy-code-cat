# Kiosk 2026-12 — proposal mockup

Static, clickable mockup of the Kiosk proposal in [KIOSK_MODE.md §12](../../specs/KIOSK_MODE.md).
It reuses the shared prototype files of [ui-review-2026-12](../ui-review-2026-12/) (`mockup.css`,
`icons.js`) so that it speaks the same visual language as the Project Hub and dashboard mockups.

Open `kiosk.html` from a local static server rooted at `docs/design/` (the CSS is loaded from the
sibling folder). Views, from the yellow bar or by URL hash:

| Hash | View |
| --- | --- |
| `#list` | App bar with the **Arcade split button** (click: start Arcade; arrow: menu where a row opens the Kiosk Hub and ↗ starts the kiosk in a new tab) and the dashboard **Kiosk** tab: a click on a card opens its Kiosk Hub; on hover, **QR ▾** (public or beta address) and *Apri come ospite*; *Nuovo kiosk* placeholder. |
| `#hub` | **Kiosk Hub** = the Project Hub declined: Info, Brief e stile, Esperienza (mode, card fields, functions), Progetti, Accesso, **Crea** (button text, generator from a library, the kiosk's reel editor, Sorprendimi), then the project sections. The kiosk name at the top switches between Arcade (default kiosk) and a public kiosk. |
| `#guest` | Guest view: **Arcade** is today's Arcade view, unchanged (placeholder); **Libreria** is the dashboard-like grid, navigable by gamepad, with the card fields chosen in the hub. Its *Crea* card and button open the **GeneratorComposer** popup: brief first with the dice (Sorprendimi), then the feature rows (icon + text chips), Andy's proposal, *Crea*. A mockup-only bar switches the same component to Vibe (site), Guided (slides), Expert (new project, *Salta*) and Project Hub Brief e stile (locked choices, *Sblocca*). The dice draw the features and Andy writes the brief, or improves the text already written. |

All names, e-mails and figures are fictitious sample data.
