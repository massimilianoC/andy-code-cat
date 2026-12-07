# UI review 2026-12 — reference mockups

Static, clickable HTML mockups produced during the owner's UI review of 2026-12-03. They are the visual
reference for [docs/guides/UI_DESIGN_SYSTEM.md](../../guides/UI_DESIGN_SYSTEM.md). They are prototypes,
not app code: the app implements the same design with Tailwind tokens and shadcn components.

Open any `.html` file directly in a browser (no server needed).

| File | Content |
| --- | --- |
| `index.html` | Dashboard (launcher home, mode bar, Andy, usage strip, project cards), Workspace, and the *Dove è finito cosa* map. The yellow bar's "▶ Simula generazione" shows Andy's working state. |
| `workspace-alt.html` | Independent alternative workspace: left rail (Chat · Versioni · Impara), floating canvas dock (Naviga/Seleziona/Modifica, devices, code), code drawer, publish popover. "▶ Simula stato" shows hidden states. |
| `hub.html` | **Project Hub — the reference screen** for colours, sidebar and buttons. URL hash deep-links: `#dati.moduli`, `#analytics`, `#map`. |
| `admin.html` | Superadmin console. Deep-links: `#users:1`, `#settings:notes`, `#map`. |
| `arcade.html` | Andy Arcade library, full screen and fluid from a 7" tablet to a TV (rem scale follows the screen height; portrait stacks detail over list): vertical title selector (newest first, X cycles A–Z / most played / best score), focused game with demo, leaderboard, synopsis, date, versions and hideable generation cost; "In scrittura" rows with Andy typing. Controller, keyboard, mouse and touch all work. Uses `andy.js`. |
| `mockup.css` | Shared prototype tokens and primitives (approximates the Tailwind theme). |
| `icons.js` | Lucide icon paths + shared menu behaviour. |
| `findhl.js` | "Cerca una funzione" find-and-highlight behaviour. |
| `andy.js` | Placeholder pixel-art Andy drawn in code (`idle` / `typing`). Final art: sprite sheet, see the manual §9. |

All names, e-mails and figures in the mockups are fictitious sample data.
