# Workspace — feature parity check (phase 3)

Checked on 2026-12-04 on the local stack with the real API (`?ui=beta` vs `?ui=classic`), desktop
1440×900 and phone 390×844. The editor (Monaco/GrapesJS) and the chat logic are untouched (AGENTS.md
UI rule 6, Rule Zero): the new interface changes the bars around them, re-skins the chat/composer
with CSS scoped to `.ws-v2`, and shares every handler with the classic one.

| Classic | New interface | Verified |
| --- | --- | --- |
| Header: ← Dashboard, name, ⚙, Build/Didact, cost badge, bell | Global bar (logo, ⌘K, Arcade, Esperto, bell, account) + workspace bar: ← Progetti, **name menu** (Info, Brief, Dati, Analytics, Media, Costi → Project Hub), publication status chip, Build/Impara, versions, cost → Hub Costi, export, Pubblica | ✓ |
| Preview header badges: format, provider, model, quality | ⓘ "Da dove viene questa versione" (provider, model, quality, format) | ✓ |
| Badges "Dati di esempio" / "Anteprima non disponibile" | Same pills in the preview toolbar | ✓ |
| ⬇ ZIP button + ExportZipDialog | Export menu → Esporta ZIP… (same dialog) | ✓ |
| 📷 capture dropdown JPG / PDF | Export menu → Immagine JPG / Documento PDF (same handler) | ✓ |
| Pubblica / Aggiorna button | Pubblica button (label: Pubblica / Aggiorna sito / Online; dot when stale) | ✓ |
| Live banner: 🌐 Live (vN), address, beta / `/p/id` address, Copia link, slug edit (check, save, remove, cancel), Rimuovi, stale warning + Aggiorna | Publish menu: status pill, stale row + Aggiorna, address with copy / open in new tab, secondary address, slug editor (same states), Rimuovi dal web, Pubblica la vN | ✓ |
| Version history dropdown (select, activate, delete, recover) | Same component in the workspace bar | ✓ |
| Tabs PREVIEW / HTML / CSS / JS / PROMPT, pending-preview dot, split view | Segmented tabs Anteprima / HTML / CSS / JS / Prompt (dot kept), split icon | ✓ |
| Inspect / EDIT / Salva versione | Ispeziona / Modifica / Salva versione (same handlers; icons only on phones) | ✓ |
| Viewport selector Desktop / Tablet / Mobile | Three device icons (same values) | ✓ |
| Selection label in code tabs | Same, in the toolbar | ✓ |
| PROGETTO tab → Project Hub | Name menu and cost in the workspace bar (sidebar Hub) | ✓ |
| Chat header "CHAT DI PROGETTO" + model picker; project name + ⚙ row | Model picker only (name and ⚙ are in the bar) | ✓ |
| Composer: attach, mic, drop hint, attachments, suggestions, voice, focus/selection chips, image tools, optimizer, auto-optimize, stop, send | Same markup re-skinned as one card; drop hint folded into the placeholder | ✓ |
| — | Search ⌘K / Esperto / account from inside the project (dashboard `?create=`, `?tab=`) | new ✓ |
| Leaving with unsaved editor changes: nothing asked | "Stai uscendo dal progetto" (Salva ed esci creates a version / Esci senza salvare / Resta qui) on every in-app exit; browser prompt on tab close / reload | new ✓ |
| Phone: two columns squeezed | One pane at a time (Chat / Anteprima switch), full height | new ✓ |

| Build / Didact switch in the header | Rail: Chat / Versioni / Impara / Progetto, panel can be hidden | new ✓ |
| Version dropdown (vN) in the header | Rail → Versioni panel: number, time, attiva / online / in visione / vuota badges, Apri, Rendi attiva, Elimina with confirm, Torna all'attiva — same handlers (`useVersionActions`) | new ✓ |
| Tabs Preview / HTML / CSS / JS / Prompt, Inspect, Edit, viewport row | Browser frame (page, version, address, sample data, ⓘ source, reload) + floating dock (Naviga / Seleziona / Modifica, Salva come versione, devices, code, prompt, back to Anteprima) | new ✓ |
| Model picker above the chat | Model chip inside the composer, same picker | new ✓ |
| Status chip | Opens the Pubblica menu | new ✓ |

Done 2026-12-04: Immagini (n) in the dock while in Modifica (same `pf-edit-scroll-to` → `pf-edit-img-click`
flow as clicking the image; replaces the side image grid in the new interface); code positions Sotto
(drawer with splitter) / Affiancato / Tutto schermo, remembered (same `splitMode` state); "Auto" chip;
dock drag / lock (position remembered, double-click or Home resets).

Open: undocking the code into a separate window; `page.tsx` (≈5.9k lines) still to be split into
feature hooks and components at the cutover. On phones, image tools open in the Chat pane (as when
the image is clicked in the preview).
