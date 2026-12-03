# Workspace — feature parity check (first pieces of phase 3)

Checked on 2026-12-04 on the local stack with the real API (`?ui=beta` vs `?ui=classic`).
Only the frame around the workspace changes so far; the editor, chat and preview are untouched.

| Classic | New interface | Verified |
| --- | --- | --- |
| Project bar (Dashboard, name, ⚙, Build/Didact, cost, bell) | Same bar, under the global bar (logo, search ⌘K, Arcade, Esperto, bell, account); the bell moves to the global bar | ✓ |
| Cost badge → cost drawer | Cost → Project Hub **Costi** (`?hub=costi`) | ✓ |
| ⚙ → Project Hub (tabs) | ⚙ → Project Hub (sidebar layout) | ✓ |
| — | Search ⌘K → another project / template; Esperto → new blank project or template (opens the dashboard create dialog via `?create=`); Tutti i template / Consumi → dashboard tab via `?tab=` | new ✓ |
| Leaving with unsaved editor changes: nothing asked | "Stai uscendo dal progetto": Salva ed esci (creates a version, then leaves), Esci senza salvare, Resta qui; notes running generations. Applies to Dashboard, search, Esperto, account menu, logout | new ✓ |
| No unsaved changes | Leaves at once, no dialog | ✓ |

Not covered yet: browser back/close tab (no `beforeunload` prompt), the workspace body (§10).
