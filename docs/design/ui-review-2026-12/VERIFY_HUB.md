# Project Hub — feature parity check (classic tabs → new sidebar)

Phase 4 of the rollout, brought forward because the new dashboard opens the hub. Same section
components (`components/projectHub/Hub*Tab.tsx`); only the frame changes (`layout="sidebar"`,
`components/hub-v2/`). Checked on 2026-12-04 on the local stack with the real API: every section
opened from the sidebar, no API error, Esc closes.

| Classic | New interface | Verified |
| --- | --- | --- |
| Title + tab bar (Info, Brief, Dati, Analytics, Media) | Sidebar: project tile, name, Online/Bozza; sections grouped (Info, Brief e stile · Dati raccolti · Risultati) with coloured tiles | ✓ |
| Dati pills (Moduli, Arcade, Record, Export) with counters | Sidebar items with the same counters (data summary API) | ✓ |
| Aggiorna + Tempo reale (Dati, Analytics) | Section header, also for Costi | ✓ |
| Info / Brief / Dati / Analytics / Media content | Same components | ✓ |
| Cost badge → CostDetailDrawer (summary + transactions) | New section **Costi**: totals, split by kind, filter chips, request table (when, kind, model, tokens, cost), row → detail (provider, infra, markup, tokens, time, source ids), "show more" pages | ✓ |
| — | "Cerca una funzione": highlights matches in the open section, Enter → next | new |
| — | "Apri il sito ↗" in the header (published sites, new tab) | new |
| Deep links `?hub=dati.moduli` | Same, plus `costi` | ✓ |

Open: close-on-outside asks first when a section has unsaved input (manual §7) — the sections do
not expose a dirty state yet; the workspace still opens the classic hub.
