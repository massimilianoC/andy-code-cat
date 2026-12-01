# Prompt pipeline effectiveness and contracts for pages, records and the export kit

> **Date:** 2026-11-30
> **Base:** `develop@a741cfa` (release 2026.11.30.11) for the code; the beta server database for
> the outputs (read-only, Appendix A).
> **Builds on:** [ARTIFACT_PATTERNS_SDK_ANALYSIS_2026-11-30.md](ARTIFACT_PATTERNS_SDK_ANALYSIS_2026-11-30.md)
> ("the analysis") and [SDK_PLAN_REVIEW_2026-11-30.md](SDK_PLAN_REVIEW_2026-11-30.md) ("the plan
> review"). Their phase names (P0, M1, P1, L1, E1, R0, P2, M2, S1, P4a, D3a, D3b) are used unchanged.
> **Scope:** Part 1 measures what the system prompt costs and what the models do with it, and
> proposes the M1 scanner rules. Part 2 specifies three pieces: `Andy.site` pages, project records
> read by the site (D3b), and the export kit.
> **What was changed:** nothing in production code. This document and its line in `docs/INDEX.md`.
> **References:** `snap:` = first 8 characters of a snapshot id. No name, slug, address, form value
> or brief text is reproduced.

---

## Stato al 2026-12-01 (branch `feat/prompt-slimming`)

Applicato, per decisione del proprietario (2026-11-30) e dalle voci sicure del §4:

- Alpine, GSAP e Chart.js tolti dal catalogo (Layer E), dalla guida alla scelta e dal Layer A; i
  grafici dei preset infographic e data-dashboard usano la skill `dataviz-svg` (SVG inline).
- CSS vanilla di default; Tailwind solo quando la richiesta lo chiede esplicitamente (K-1).
- M-1: regole di codifica JSON in quattro righe, con gli escape corretti nel testo composto e un
  test che lo verifica; il blocco "MANDATORY SPLIT" è unito a queste righe.
- D-1 tabella di accoppiamento sostituita da una riga; K-2 Google Fonts ammesso; K-4 eccezione
  onclick tolta; K-9 "prefer leveraging approved CDN libraries" tolto.
- D-3, D-4: dal Layer P tolte le righe ripetute (formato, wrapper, escape, 30 KB) e gli obiettivi
  di token; resta il tetto massimo.
- D-5: tolte le righe su commenti HTML (già rimossi al salvataggio) e indentazione.
- D-8: `creative-canvas-p5` tolto dalla cartella videogame.

Il gate `promptContradictions.test.ts` vieta ora Alpine, GSAP e Chart.js in tutti i testi composti.
Prompt composto del preset di test: da 36.875 a 31.481 caratteri. Non toccati: Layer C (M-8),
skill visive (M-5), media contract (D-2), composizione per famiglia (F-1, F-2), da fare in seguito.
I progetti con un template di prompt salvato in `llm_prompt_configs` mantengono il loro testo.

## 0. Sintesi per il proprietario (italiano)

1. **Il prompt di sistema pesa 28–42 mila caratteri (7–10,6 mila token) prima del brief**, e in produzione arriva a 42–49 mila. Il 60–89% è identico per tutti i preset (Layer A, E e la policy di budget): un sito riceve le istruzioni per Phaser e A-Frame, un gioco quelle per AOS e Swiper.
2. **La stessa regola è scritta più volte.** Il contratto delle immagini compare tre volte, il formato della risposta in tre layer, la navigazione ad ancore in tre. Il brief guidato viene inviato due volte nello stesso turno (nel Layer C e come messaggio utente) in 20 primi turni su 27.
3. **C'è un errore nel testo che arriva al modello:** gli esempi sulle sequenze di escape JSON del Layer E perdono le barre rovesciate durante la composizione, così l'esempio marcato "sbagliato" è JSON valido e quello marcato "giusto" non lo è. I modelli producono comunque JSON valido (38 su 38), quindi quel blocco si può ridurre a tre righe corrette.
4. **Le regole precise e a forma di API vengono rispettate, quelle generiche no.** Rispettate: un solo `script.js`, apici singoli, segnaposto delle immagini, niente `localStorage`, chiamate `AndyArcade` (3 giochi su 3 dopo il nuovo prompt, contro 0 su 19 prima). Ignorate: HTML sotto 30 KB (13 su 38 lo superano), niente commenti HTML (19 su 38 li hanno), immagini lazy (7 su 16), link che portano davvero da qualche parte (12 siti su 24 hanno `href="#"`).
5. **Il Layer V dei form non ha ancora consegnato un form funzionante:** tre generazioni lo avevano nel prompt, zero hanno prodotto slot e manifest validi. In un caso il manifest è stato scartato per un campo di troppo e il sito è andato online con lo slot vuoto (corretto il giorno stesso con la riparazione automatica). Conferma la direzione: ciò che si può controllare o riparare in modo deterministico non va chiesto al modello.
6. **Il costo maggiore non è nel prompt ma nelle modifiche successive:** ogni modifica non focalizzata riscrive l'intero artifact (mediana 21,7 mila token di output, come una prima generazione) partendo da un contesto troncato a 16.000 caratteri, in 21 casi su 21. Nei giochi il JavaScript non rientra mai nel contesto. Va trattato come difetto, non come ottimizzazione.
7. **Risparmio proponibile sul prompt: tra il 50 e il 57%** (sito da 9,2 a circa 4,0 mila token, gioco da 10,6 a circa 5,3 mila), più circa 1.500 token al primo turno togliendo il brief doppio. Sull'output: una lista di 12 schede occupava il 43% dell'HTML di un sito; con le liste dati dell'SDK scende a un solo modello di scheda (stima: 4.700 token in meno su quel sito).
8. **Scanner M1:** 65 controlli deterministici con criterio di esito, più cinque prove dinamiche per il batch di stress. Ogni artifact riceve un profilo e un punteggio; il batch è superato solo se form, pagine e giochi usano l'SDK senza codice doppio.
9. **Contratti:** le pagine usano `data-andy-page` e link `#/id`, senza una riga di routing scritta dal modello (circa 100 token di prompt). I dati del sito si dichiarano nel manifest v2, il proprietario li approva al publish, il sito legge solo i record pubblicati e i campi pubblici. Il kit di export ha tre cartelle (`site/`, `data/`, `server/`): il sito si apre anche con doppio clic, il server incluso (Node, zero dipendenze) salva form e salvataggi nei file del dump.
10. **Ordine:** M1 e il batch di riferimento subito; kit di export con form e Arcade appena P2 è pronto, prima delle pagine; poi pagine, poi dati del sito, che si agganciano allo stesso adattatore senza toccare il kit.

---

## Part 1 — Prompt pipeline effectiveness

### 1. What is sent

#### 1.1 Composition per preset

Composed with `composeSystemPromptWithLayers()` from a throwaway script (Appendix A.1): default
pre-prompt, budget policy, template skills from `docs/skills/template-skills/by-template/`, output
language Italian, no project context. Characters per layer; tokens estimated at 3.94 characters per
token, the median measured on 38 stored turns (range 3.15–4.27, §A.3).

| Preset | A | L | B | V | S | E | P | Total chars | Est. tokens |
|---|---|---|---|---|---|---|---|---|---|
| (no preset), neutral | 7,885 | 296 | 345 | 2,032 | 0 | 12,048 | 4,677 | 27,728 | 7,040 |
| landing | 7,885 | 296 | 1,429 | 2,032 | 7,560 | 12,048 | 4,677 | 36,446 | 9,250 |
| website | 7,885 | 296 | 1,397 | 2,032 | 7,297 | 12,048 | 4,677 | 36,151 | 9,175 |
| form | 7,885 | 296 | 1,303 | 2,032 | 4,685 | 12,048 | 4,677 | 33,445 | 8,490 |
| manifesto | 7,885 | 296 | 1,242 | 2,032 | 7,973 | 12,048 | 4,677 | 36,672 | 9,310 |
| a4poster | 7,885 | 296 | 2,247 | 2,032 | 6,665 | 12,048 | 4,677 | 36,369 | 9,230 |
| infographic | 7,885 | 296 | 4,089 | 2,032 | 8,989 | 12,048 | 4,677 | 40,535 | 10,290 |
| data-dashboard | 7,885 | 296 | 1,312 | 2,032 | 6,477 | 12,048 | 4,677 | 35,246 | 8,945 |
| slideshow | 7,885 | 296 | 1,833 | 2,032 | 5,075 | 12,048 | 4,677 | 34,365 | 8,720 |
| keynote | 7,885 | 296 | 1,695 | 2,032 | 8,436 | 12,048 | 4,677 | 37,588 | 9,540 |
| videogame | 7,885 | 296 | 9,025 | — | 7,414 | 12,048 | 4,677 | 41,789 | 10,605 |
| freerunner | 7,885 | 296 | 8,646 | — | 5,502 | 12,048 | 4,677 | 39,498 | 10,025 |
| seriousgame | 7,885 | 296 | 8,746 | — | 4,626 | 12,048 | 4,677 | 38,722 | 9,830 |
| game3d | 7,885 | 296 | 8,817 | — | 4,992 | 12,048 | 4,677 | 39,159 | 9,940 |
| vr-aframe | 7,885 | 296 | 1,423 | 2,032 | 4,186 | 12,048 | 4,677 | 33,066 | 8,390 |
| interactive-story | 7,885 | 296 | 1,420 | 2,032 | 4,642 | 12,048 | 4,677 | 33,519 | 8,510 |

Totals include layer markers and separators. No skill was dropped by the 12,000-character budget.

**A + E + P = 24,610 characters (about 6,250 tokens) are identical for every preset**: 59% of the
largest prompt, 89% of the smallest.

What production adds (measured on the stored traces of November):

- Layer C, the style context: median 6,950 characters on first turns, up to 11,693. It carries the
  whole guided brief (§2.2).
- Layer E grows by a model template: 158 characters for most models, 783 for one of them.
- Layer D when a document is attached: 17,585 characters in the one case observed.
- Stored totals on 2026-11-30: 42,490 characters for a website, 46,651–48,758 for games; measured
  prompt tokens on first turns 11,727–13,452.
- `llm_prompt_configs` holds 0 documents on the beta server: no project stores its own copy of
  Layer E. Finding C-12 of the plan review is therefore not a blocker there, and the library
  catalogue can move to a platform-owned segment without a migration.

#### 1.2 Inside the fixed layers

| Layer | Block | Chars |
|---|---|---|
| A | Completeness and ship-readiness contract | 1,646 |
| A | Non-negotiable rules | 1,910 |
| A | HTML compactness | 511 |
| A | Visibility without JS | 1,600 |
| A | Interactive reliability (games, fullscreen, canvas) | 1,046 |
| A | Canvas and game-engine container rules | 949 |
| E | Response format | 336 |
| E | JSON encoding rules | 1,282 |
| E | HTML attribute quoting | 542 |
| E | Approved CDN libraries | 5,154 (of which game, canvas and XR engines 2,069; AOS 718; Swiper and GLightbox 754) |
| E | Library pairing table | 1,254 |
| E | Library selection guidance | 866 |
| E | CSS and JS split | 629 |
| E | Images and media placeholders | 1,589 |
| E | Conversation context | 291 |
| P | Output budget policy | 1,449 |
| P | Media contract | 2,723 |
| P | Reasoning budget | 505 |

Arcade module inside Layer B of the four game presets (7,340 of about 9,000 characters): controls
964, ARCADE SDK 2,770, structure 1,157, game feel 716, score 553, libraries and audio 866,
originality 251.

Skills: 21 documents, 1,154–2,652 characters each. Four generic visual skills are shared by five to
seven presets (`anti-ai-slop-ui-review` 7, `brand-led-identity-system` 7,
`modern-impact-visual-direction` 6, `product-interface-craft` 5); `game-input-and-loop` by four.

### 2. Redundancy, contradictions, dead weight

#### 2.1 The same instruction in several layers

Lines carrying the same instruction in the composed prompt of one preset (website unless noted):

| Instruction | Layers (lines) | Chars |
|---|---|---|
| Media placeholders `asset://media/<key>` and `mediaManifest` | E 3 + 1, P 3 + 5 | about 5,200 across three blocks (E "Images", P bullets, P "Media contract") |
| Response is one raw JSON object, no fences | E 2, P 1 | 244 |
| `artifacts.css` and `artifacts.js` are plain strings | A 1, E 3, P 1 | 359 (plus the 629-character block in E) |
| Quoting and escaping | E 5, P 1 | 447 (plus 1,824 of examples) |
| HTML under 30 KB | A 1, P 1 | 207 |
| Completeness, publish-ready | A 5, V 1, P 1 | 1,307 |
| AOS | A 1, E 5 | 1,086 |
| Tailwind | A 3, E 3 | 760 |
| No modules, no imports | A 1, E 2 | 501 |
| Anchor navigation | A 1, B 2, S 3 | 669 |
| Lazy images | A 1, B 1 | 168 |
| Game playable by keyboard and pointer (videogame) | A 1, B 1, S 1, E 2 | 936 |
| Phaser (videogame) | A 2, B 1, S 8, E 4 | 1,406 |

Whole-document duplicates:

- `website-information-architecture` (1,341 characters) restates the structure list of the website
  preset module in Layer B, section by section.
- `game-input-and-loop` (2,652) restates the controls, loop and feedback rules of the Arcade module.
- The four generic visual skills overlap each other: "avoid default SaaS sameness", "avoid default
  blue/purple SaaS palettes", "no identical cards grid", "break repetitive card grids" are one
  instruction written four times.

#### 2.2 The brief is sent twice

On a guided first turn the user message is the project brief, and Layer C embeds the same brief in
the system message. Measured on the 27 first turns stored since September: the first 1,200
characters of the user message occur verbatim inside the system prompt in **20 of 27** (the other
seven carry a short style layer and no structured brief). Median duplicated text: about 6,000 characters,
about 1,500 tokens, on every guided first turn.

Inside Layer C the audience and style paragraphs are then repeated a second time as "Target
audience" and "Style notes" lines, followed by tag lists that look like every option of the
moodboard at once (several palettes, several visual styles, several reference styles). The layer
ends with "use the style context above as a mandatory design constraint". In the case read
(snap:51073759) the tag lists named styles that the brief of the same layer excluded.

#### 2.3 A defect in the text that reaches the provider

`DEFAULT_PRE_PROMPT` (`GetLlmPromptConfig.ts`) is a JavaScript template literal. The "JSON ENCODING
RULES" block writes its examples with backslashes that the literal consumes. In the composed prompt,
and in every stored `effectiveSystemPrompt` checked (6 of 6 on 2026-11-30):

- "Line break -> " is followed by a real line break instead of the two characters backslash-n;
- "HTML attribute quotes -> " shows a bare quote;
- the example labelled WRONG, `"<html lang=\"it\">"`, is correctly escaped JSON;
- the example labelled RIGHT for line breaks contains a raw newline inside a JSON string, which is
  invalid JSON.

So the block teaches the opposite of what it means. Outputs are valid anyway (§3.1), which shows
how little this block contributes: the models rely on the response format parameter and on their
own habits.

#### 2.4 Contradictions still present after P0

| # | Instruction | Against | Observed effect |
|---|---|---|---|
| K-1 | "Choose Tailwind CDN OR vanilla CSS, never both" (A) | "Even when using Tailwind, still put custom CSS in artifacts.css" and "put reusable custom rules in artifacts.css" (E); "do not repeat identical class lists, factor them into a CSS rule" (A) | With CDN Tailwind a repeated class list can only be factored by writing vanilla CSS, which the first rule forbids. 12 of 13 recent Tailwind sites repeat more than 2 KB of identical long class lists (median 4.7 KB); 0 of 11 vanilla sites do. |
| K-2 | "Only use CDNs from this list. Do not reference any other external URLs" (E) | "fonts, icons via CDN" (A); Google Fonts is not in the list | 36 of 46 recent generations load Google Fonts. |
| K-3 | "Single quotes for ALL HTML attributes" (E) | every snippet in A, E and P uses double quotes (`<script src="script.js">`, `loading="lazy"`, `data-media-key="<key>"`, the whole catalogue); P adds "use `\"` for quotes inside HTML" | Models use single quotes regardless (38/38). |
| K-4 | "Exception: JavaScript inside onclick/onX attributes may use double quotes" (E) | "never embed script logic… as event attributes" (A) | No event attributes since September; the exception is dead text. |
| K-5 | Alpine "for dropdowns, tabs, accordions", pattern with `x-show` (E) | "`x-show`, `x-collapse`, `x-cloak`, `x-transition` are forbidden unless…" (A) | Alpine loaded 0 times in 46. |
| K-6 | Phaser pattern: "also bind pointer/touch so the game is playable without a physical keyboard" (E); "make the experience playable with pointer/touch" (A) | Arcade module: "keyboard first… never write touch controls" (B) | Not visible in the three new games; the conflict is latent. |
| K-7 | The videogame preset loads the skill `creative-canvas-p5` (1,831 chars) | Arcade module: "do not use p5 for arcade games" | p5 used 0 times. |
| K-8 | "Target roughly 24,000–32,000 completion tokens for most requests" (P) | "HTML under 30 KB", "keep artifacts concise" (A, P) | Median completion 19,353 tokens on first turns; raw HTML over 30 KB in 13 of 38. |
| K-9 | "Prefer leveraging approved CDN libraries" (A) | "Never include a library unless you actually use it", "simple pages: Tailwind only" (E) | Only Lucide (25) and Tailwind (15) are used at all. |
| K-10 | Layer C tag lists "mandatory" | the brief in the same layer | §2.2. |
| K-11 | Generated briefs ask for "field validation and a confirmation message" as functional requirements | Layer V: never write validation, submit or success | The brief stage does not know that forms are platform forms (§3.3). |
| K-12 | "Evolve the previous artifacts… keep diffs minimal" (E) | the message builder shows only the first 16,000 characters of the artifact (§3.5) | The model cannot preserve what it is not shown. |
| K-13 | Arcade: "call `AndyArcade.fit(canvas, width, height)`" | the 3D engine owns its canvas and size | 0 of 2 Three.js games call `fit`; the rule needs a sentence for engine-managed canvases. |

#### 2.5 Instructions the model cannot verify or act on

- **Sizes and budgets it cannot count:** "HTML under 30 KB", "total output under 64,000 tokens",
  "target 24,000–32,000 completion tokens", "internal reasoning under 2,000 tokens". The implied
  share of completion tokens that is not visible output differs by model and not by instruction:
  about 16% for the most used model, 38% for another, 64% for a third (§A.3). Reasoning is governed
  by the request parameters, which `chatRequestAdapter.ts` already sets per model.
- **Checks that need a renderer or a user:** "recognizable from a screenshot at 25 percent size",
  "visual hierarchy still works when all text is replaced with grey blocks", "a first-time user can
  start playing within 3 seconds", "works after iframe reload", "sufficient colour contrast (WCAG
  AA)". Every skill ends with four or five such "output checks" (about 300 characters each).
- **Self-audits a deterministic step already performs:** "before emitting the HTML, audit it for
  these markers" (library pairing; repair R-1 does it), "do not add HTML comments"
  (`normalizeStoredHtml` strips them), "levels are checked at load for reachability or solvability"
  (asks the model to write a solver).
- **Implementation facts:** "the backend persists the binary as a project asset and replaces the
  placeholder with `/p/media/:assetId`", "platform runtime preparation happens after generation",
  "Selection source: filesystem by-template folder", the `Source:` and `Applies to:` lines and the
  reference links of each skill.
- **Structures owned by the runtime:** the form preset asks for a stepper, a review step with quick
  edit and a success state with next steps. The model cannot know which of these the form runtime
  renders; only the manifest fields are its to write.

#### 2.6 Dead weight by measured use

46 full generations since 2026-09-01 (24 sites, 22 games by content):

| Prompt text | Chars | Used |
|---|---|---|
| AOS (catalogue, pairing row, Layer A sentence) | about 1,400 | 0 (AOS attributes only in the legacy cohort; repair R-1 covers them) |
| Swiper, GLightbox (catalogue, pairing rows) | about 1,300 | 0 |
| Alpine (catalogue, two Layer A sentences) | about 1,100 | 0 |
| GSAP, Chart.js | 577 | 0 |
| Phaser (catalogue pattern, two Layer A rules, the `arcade-physics-phaser` skill, repair R-3) | about 3,800 | 0 of 22 games |
| Matter.js, p5.js, A-Frame for non-XR presets | about 1,000 | 0 |
| Game engines in the prompt of a website, landing or form | 2,069 + 1,995 (Layer A game blocks) | not applicable to the format |
| UI libraries in the prompt of a game | about 3,000 | not applicable to the format |

Decision 2 of the owner keeps AOS, Swiper and GLightbox until platform components replace them, one
at a time. That concerns whether they are *allowed*; it does not require every preset to carry
their full text, nor the pairing table that repeats the catalogue.

### 3. Adherence, measured on outputs

Sources: the corpus of the analysis (198 snapshots) plus the snapshots created since, 203 in all;
numeric metrics on 79 raw model responses stored since September, of which 38 carry artifacts
(Appendix A). Three cohorts of full, non-focused generations:

- **C1** before 2026-09-01, legacy pipeline: 154.
- **C2** 2026-09-01 to the morning of 2026-11-30: 43.
- **C3** afternoon of 2026-11-30, after P0 and "forms always active" (releases 2026.11.30.5–.9): 5
  (1 website, 1 landing follow-up, 1 videogame, 2 game3d).

C3 is small. Its numbers show direction, not rates; the stress batch of §6 exists to replace them.

Two measurement traps, both avoided here: stored HTML is re-serialised by the id injector, so
attribute quoting and comments must be read from the raw response; and stored HTML carries
`data-pf-id` attributes (median 17% of its bytes, up to 25%), so sizes must be taken from the raw
response or after stripping them.

#### 3.1 Rules that are respected

| Rule (layer) | C1 | C2 | C3 | Source |
|---|---|---|---|---|
| Exactly one `script.js`, last in body, no defer/async/module (A) | 18/154 | 43/43 | 5/5 | stored |
| No inline script (A) | 57/154 | 40/43 | 5/5 | stored |
| No `<style>` in HTML, stylesheet referenced once (A, E) | 44/154 | 43/43 | 5/5 | stored |
| Platform file names only (A) | 142/154 | 43/43 | 5/5 | stored |
| No framework, no modules (A, E) | 139/154 | 43/43 | 5/5 | stored |
| Tailwind pinned to the catalogue version (E) | 61/154 | 43/43 | 5/5 | stored |
| No `localStorage`, `sessionStorage`, `indexedDB`, cookies (A) | 153/154 | 43/43 | 5/5 | stored |
| No placeholder copy, alt text on every image (A) | 149/154 | 43/43 | 5/5 | stored |
| Response parses as JSON, starts with `{`, no fences (E, P) | — | 38/38 raw | | raw |
| Single quotes on HTML attributes (E) | — | 38/38 raw (median share 1.00) | | raw |
| Media placeholders, no provider image URLs, `data-media-key` on every image (E, P) | — | 21/21 with images | | stored |
| 2-space indentation (A) | — | 4-space in 2/38 raw | | raw |

The step from C1 to C2 on the structural rules confirms the observation of the analysis: an
explicit, concrete, non-contradicted rule changes behaviour. Each of these is one sentence; none
needs the three statements it currently has.

#### 3.2 Rules that are ignored or only partly followed

| Rule (layer) | Result | Note |
|---|---|---|
| HTML under 30 KB (A, P) | raw HTML over 30,000 characters in **13/38**; stored HTML over in 16/24 sites | cannot be counted by the model (§2.5); Tailwind sites 11/13 over |
| No HTML comments (A) | comments in **19/38** raw responses | stripped at commit anyway |
| Lazy images below the fold (A, B) | at least half of the images lazy in **7/16** sites with images | stated twice, deterministic to fix |
| Links resolve to real sections (A, B, S) | **12/24** recent sites contain `href="#"` (16 links); 0 broken `#id` anchors | the model has no place to send privacy, terms and social links |
| No inline `style=` (A) | present in 9/38 raw responses | low impact |
| Content visible without JS (A) | hidden-by-default content revealed only by a JS observer in 3/43 (C2), one of them the landing generated on the morning of 2026-11-30 | 1,600 characters of rules do not prevent it |
| Menu toggle with `aria-expanded` | 6 of 7 hand-written toggles | better than the 4/13 of the active corpus; still hand-written each time |
| Factor repeated class lists (A) | 12/13 Tailwind sites repeat more than 2 KB | K-1 |
| JS comments (no rule) | median 7.4% of the JS, up to 19% | no instruction exists; a line would save it |

#### 3.3 Layer V: three generations, no working form

| Snapshot | Preset, date | Layer V | Output | Result |
|---|---|---|---|---|
| snap:73a6af9b | form, 2026-11-23 | yes | no slot, no `<form>`, ten inputs outside any form with a hand-written wizard (35 step references in JS), `serviceManifest: null` | a fake form that the slot rule does not catch because there is no `<form>` tag |
| snap:47d286f4 | form, follow-up | yes | no inputs at all | form removed |
| snap:51073759 | website, 2026-11-30 | yes (platform default) | one empty slot, a manifest with one form of one step and **six fields** | manifest refused by the five-per-step limit and dropped; the site was published with an empty slot; the generated JS also reaches into the platform form (`select[name=…]`) to preselect a value |

The third case was fixed the same day (release 2026.11.30.10: an oversized step is split, other
invalid manifests are reported to the owner). It is the clearest example in the corpus of the
principle this review recommends: the limit was in the prompt, the model broke it, and the right
answer was a deterministic repair, not a stronger sentence.

Before Layer V reached every preset, 19 of 21 recent sites with a form wrote a custom `<form>` with
a submit handler and no network call.

The landing follow-up of 2026-11-30 (snap:2238492d) still carries a hand-written form with a submit
handler: its prompt was composed minutes before the release that made Layer V unconditional.

#### 3.4 Arcade contract: the best-followed part of the prompt

Games by content, full generations. C2 games mostly predate the Arcade module (2026-11-25).

| Check | C2 (19) | C3 (3) |
|---|---|---|
| `AndyArcade.configure()` called | 0 | 3 |
| Every SDK call guarded | 1 | 3 |
| Pause and resume hooks | 0 | 3 |
| `vibrate()` used | 0 | 3 |
| Hand-written touch controls or on-screen buttons | 9 | 0 |
| WASD and arrows | 4 | 3 |
| Enter starts, P pauses | 2 and 3 | 3 and 3 |
| Fixed-step loop with accumulator | 2 | 3 |
| Controls legend | 4 | 3 |
| Pause on `visibilitychange` | 1 | 2 |
| Reduced-motion toggle | 0 | 2 |
| Engine global checked after the CDN tag | 0 | 2 of 2 with an engine |
| "NEW BEST" label | 0 | 2 |
| `submitScore` exactly once | — | 2 (the third calls it from two code paths: game over and win) |
| `AndyArcade.fit()` | 0 | 1 (the two Three.js games do not: K-13) |
| `save`/`load` | 0 | 0 (optional) |
| One full screen and nothing else | 11 without page chrome | 2 (the third wraps the game in a document with header, navigation and a form) |
| Own audio code | 11 games; median 24 lines over the 19 | 3 games, 33–38 lines |

The contract is long (7,340 characters) but it is concrete, shaped like an API, and no longer
contradicted since P0. The remaining misses are the candidates for the SDK (`loop`, `sfx`, `best`)
and for scanner checks, not for more prose.

#### 3.5 Follow-up turns: full rewrite from a truncated view

Not a system-prompt issue, but the largest effect found.

- A non-focused follow-up sends the current artifact as one block, HTML first, then CSS, then JS,
  cut at `LLM_ARTIFACT_CONTEXT_MAX_CHARS` = 16,000 (`llmMessageBuilder.ts`). In the stored traces
  the block ends with the truncation marker in **21 of 21** follow-ups that carry an artifact;
  the artifacts were 44–95 KB. For a typical game (HTML 6–8 KB, CSS 8–14 KB, JS 25–60 KB) the JS is
  never in the context. For a Tailwind site the cut falls in the middle of the HTML.
- The response contract still asks for the complete artifact. Median completion on follow-ups is
  21,699 tokens against 19,353 on first turns (15 and 23 turns): every small change costs a full
  generation, and the parts the model did not see are rewritten from the history and from what
  remains of the brief.
- 13 of 24 follow-ups carry the same text twice in the history (typically the previous assistant
  summary repeated as a user message of identical length).
- With a 42–49 K system prompt, the 64,000-character context budget leaves between about 850 and
  5,000 characters for history once the artifact block is added.

Under Rule Zero ("never fail silently") this is a defect to triage, not an optimisation: the
context is cut without any record that the cut happened, and the result is stored as if it were an
edit of the previous version. Options, in order of preference: (1) send the whole artifact, which
the smaller system prompt of §4 makes affordable; (2) extend the section-aware patch path, which
exists for focused edits, to ordinary follow-ups; that changes how a version is produced and needs
its own proposal. In both cases the truncation must be recorded in the prompting trace.

#### 3.6 Where the output bytes go

- Sites since September: median completion 19,736 tokens for a 54 KB response. Games: 21,400 for
  54 KB.
- Tailwind sites: class attributes are 35% of the HTML (median), against 7% for vanilla sites.
  Totals are similar (52.7 KB against 57.9 KB) because vanilla sites carry 13–25 KB of CSS.
- Repeated content: in snap:51073759 twelve event cards take 20.4 KB of a 47.7 KB HTML (43%). One
  card is 1,714 bytes of which 312 are text.
- Hand-written platform behaviour: the shares of the analysis (§2.3) stand. In the new website the
  whole 2.5 KB of JS is a menu toggle, a category filter and a scroll-to-form helper.
- Indentation is 15.7% of the raw HTML characters; JS comments 7.4% of the JS.

### 4. Proposed changes

Each row says what happens to the text and where the guarantee moves. Savings are input tokens per
turn at 3.94 characters per token unless marked "output".

#### 4.1 Delete

| # | Text | Reason | Saving |
|---|---|---|---|
| D-1 | Library pairing table (E, 1,254) | repeats the catalogue entries; repair R-1 covers the only pair ever broken | 320 |
| D-2 | Two of the three statements of the media contract (keep one, in P) | respected 21/21; one statement is enough | 990 |
| D-3 | P lines that restate the response keys, the wrappers rule, the escaping rule and the 30 KB target | already in E and A | 180 |
| D-4 | P token targets ("8,000–32,000", "24,000–32,000") | uncountable, and an anchor towards large outputs (K-8) | 90; output effect to be measured |
| D-5 | "Do not add HTML comments", "use 2-space indentation" (A) | the first is enforced at commit, the second is the models' default | 30 |
| D-6 | The onclick exception (E), the Alpine sentences (A) and the Alpine pattern (E) if Alpine leaves the catalogue | dead text (K-4, K-5); Alpine removal is an owner call under decision 2 | 280 |
| D-7 | Skill metadata: `Source:`, `Applies to:`, reference links, "Selection source", the duplicated title | not instructions | 100–150 per skill, 400–700 per preset |
| D-8 | `creative-canvas-p5` from the videogame folder | contradicts the module (K-7) | 480 |
| D-9 | `website-information-architecture` sections that repeat Layer B | duplicate | 230 |
| D-10 | "Output checks" and "acceptance checks" that need a renderer or a user (all skills) | unverifiable (§2.5) | 70–90 per skill |

#### 4.2 Shorten or merge

| # | Text | Change | Saving |
|---|---|---|---|
| M-1 | JSON encoding rules, attribute quoting, CSS/JS split, response format (E, 2,789) | one block of about 600 characters, written with correct escapes: one raw JSON object; single quotes on every HTML attribute; `\"` and `\n` inside strings; css and js as plain strings. Fix the template-literal escaping in the same change and add a test that the composed text contains the two-character sequences | 555 |
| M-2 | Completeness contract (A, 1,646) plus its echoes in P and in the game block | about 600 characters | 265 |
| M-3 | Visibility without JS (A, 1,600) | about 500 characters once the scanner check `REVEAL_JS_GATED` and repair R-1 carry the guarantee | 280 |
| M-4 | Layer V (2,032) | about 1,200: three ownership bullets instead of six; drop "visible fields per step" (now repaired); keep the type list for providers without schema enforcement | 210 |
| M-5 | Four generic visual skills (5,154 on website) | one "visual direction" skill of about 1,600 characters | 900 on website, 560 on landing |
| M-6 | `game-input-and-loop` (2,652) | keep the 800 characters that the Arcade module does not say | 470 |
| M-7 | `arcade-physics-phaser` (2,361) | 600 characters, since "prefer plain Canvas 2D" and Phaser was used 0 times in 22 | 445 |
| M-8 | Layer C | the brief once per turn: Layer C keeps it (it must persist across turns), the first user message carries the source request only; drop the repeated audience and style lines; send moodboard tags only when the owner selected them, never the full option list | 1,500 on guided first turns, about 230 on every turn |

#### 4.3 Compose by format family instead of sending everything to everyone

Deterministic from the preset, like `VIEWPORT MODE` already is; traced in `layers[]` as today. This
is one composition rule, not a flag.

| # | Text | Change | Saving |
|---|---|---|---|
| F-1 | Library catalogue (E) | move from the owner-editable template to a platform-owned segment; document presets get UI, icons, charts and reveal libraries; game presets get engines only (the Arcade module already pins them); XR gets A-Frame and Three.js | 610 on sites, 860 on games |
| F-2 | Interactive reliability and canvas container rules (A, 1,995) | game, XR and fullscreen presets only; for Arcade presets reduce to the 400 characters the module does not already say (removes K-6) | 505 on the other twelve presets, 405 on games |
| F-3 | Layer V for print and deck presets | keep (owner decision); no change | — |

Explicitly add Google Fonts to the allowed hosts (K-2): it is used by 78% of generations and the
alternative is a rule everybody breaks.

#### 4.4 Move into an SDK capability

| # | Today | Replaced by | Prompt | Output |
|---|---|---|---|---|
| S-1 | Accumulator sentence, audio sentence, "NEW BEST in memory" (Arcade module) | `loop`, `sfx`, `best` (slice S1) | −230 | about −2,000 per game (estimate of the analysis: audio 130 lines, loop 47) |
| S-2 | SDK guard on every call | bundle always present, also in the ZIP (§9) | −80 | one branch per call site |
| S-3 | Hand-written menu toggle, page switching | `Andy.site` (§7) | +170 | −150 to −400 per site, and pages that work |
| S-4 | Repeated cards written in HTML or as a JS array | `data-andy-list` (§8) | +215 | −4,700 on the measured site (43% of its HTML becomes one template plus a seed of about 350 bytes per record) |
| S-5 | Hand-written forms | Layer V slot (P1, done in the prompt) | 0 | −1,200 to −1,600 per site with a form (analysis) |

#### 4.5 Enforce deterministically instead of prompting

| # | Rule today | Deterministic step | Then the prompt line |
|---|---|---|---|
| E-1 | Lazy images (A, B) | at delivery preparation add `loading="lazy"` to every `<img>` except the first in document order | deleted |
| E-2 | Form step limits (V) | `splitOversizedFormSteps` (shipped) | deleted |
| E-3 | Slot must be empty, one per form (V) | scanner `FORM_SLOT_*`; publish refuses | one bullet instead of three |
| E-4 | No storage APIs (A, skill) | scanner `STORAGE_USED` (parsed identifiers) | one sentence, stated once |
| E-5 | Approved hosts only (E) | scanner `STRUCT_EXTERNAL_HOST`; the published CSP already blocks the rest | one sentence |
| E-6 | Visibility without JS (A) | scanner `REVEAL_JS_GATED`, repair R-1 | M-3 |
| E-7 | Links resolve (A, B, S) | scanner `LINK_DEAD`, `LINK_ANCHOR_BROKEN`; legal links become platform pages (L1) | one sentence naming the legal hrefs |
| E-8 | HTML size (A, P) | profile field `bytes`; shown as a diagnostic above a threshold | one sentence without a number the model cannot check |
| E-9 | Brief stage unaware of platform forms (K-11) | one sentence in the brief prompts: a form on the site is a platform form; describe what it collects, not how it validates or confirms | — |

#### 4.6 Result

| Preset | System prompt today | After §4.1–4.3 and 4.5 | Change |
|---|---|---|---|
| website | 36,151 chars, about 9,175 tokens | about 15,700 chars, about 4,000 tokens | −57% |
| videogame | 41,789 chars, about 10,605 tokens | about 21,100 chars, about 5,350 tokens | −50% |

Website by layer: A 3,540, B 1,397, V 1,200, S 2,350, E 4,600, P 2,300, L 296. Videogame: A 3,935,
B 9,025, S 1,915, E 3,630, P 2,300, L 296; slices S1 and the export kit (S-1, S-2) then take about
310 tokens out of B. The SDK blocks of Part 2 add back about 100 tokens (pages), 70 (menu) and 215
(data lists) where the preset uses them.

Input tokens are the cheaper side. The point of the reduction is that every remaining sentence is
stated once and is either followed in the measurements or checked by the scanner. The larger money
is on the output side: follow-up turns (§3.5), repeated content (S-4), and hand-written platform
behaviour.

One unmeasured option: the composition order places preset-dependent layers (B, S, C) before the
fixed E and P, so only Layer A is a stable prefix. Providers that cache prompt prefixes
automatically would reuse about 2,000 tokens today and about 6,000 if the fixed platform text came
first. Whether the providers in use apply such caching through the gateway was not verified; test
before changing an order that `PROMPT_LAYER_SSOT_SPEC.md` declares.

### 5. M1 scanner: rule set

Static and deterministic: cheerio for HTML, the existing JS parser for identifiers and call sites,
declaration-level matching for CSS. Input is the artifact plus the manifest; never project settings
(finding C-8). Sizes are computed after removing `data-pf-id`. Output is the `artifactProfile` of
the plan review §7.2 with two additions: `bytes: { html, css, js }` and `score`.

Severity: **F** = fail (broken behaviour, or a publish refusal for versions generated under the new
contract), **W** = warn, **I** = info. "Applies" uses facts of the artifact (a preset id is used
only to decide that the Arcade checks apply, as in C-11).

#### 5.1 Structure and delivery

| Code | Detect | Fails when | Sev |
|---|---|---|---|
| `STRUCT_SCRIPT_REF` | `script[src]` whose path is `script.js` | count ≠ 1, or not the last element of `body`, or `defer`/`async`/`type=module` | F |
| `STRUCT_INLINE_SCRIPT` | `script` without `src` and with content (JSON types excluded); attributes named `on*` | any | F |
| `STRUCT_STYLE_REF` | `link[rel=stylesheet][href=style.css]`; `style` elements | not exactly one link when CSS is non-empty and Tailwind is absent; any `style` element | F |
| `STRUCT_LOCAL_FILE` | `src`/`href` to a relative file other than `style.css`, `script.js`, `legal/*` | any | F |
| `STRUCT_EXTERNAL_HOST` | absolute URLs on `script`, `link`, `img`, `iframe`, CSS `url()` | host and path prefix outside the registry allow-list (catalogue entries, fonts host, platform media) | F |
| `STRUCT_LIB_UNPINNED` | catalogue library loaded with another version or path | any | W |
| `STRUCT_LIB_UNUSED` | library loaded, its marker or global never referenced | any | W |
| `STRUCT_MODULE` | `type=module`, `import` or `export` statements, import maps | any | F |
| `JS_SYNTAX` | existing generated-JS gate | parse error | F |
| `SDK_REDEFINED` | assignment to `window.Andy`, `window.AndyArcade`, or a top-level declaration with those names | any | F |
| `ANDY_MARKER_UNKNOWN` | every `data-andy-*` attribute | name not in the registry | F |
| `ANDY_VALUE_INVALID` | marker values with a closed list or a pattern | value outside it | F |
| `STORAGE_USED` | identifiers `localStorage`, `sessionStorage`, `indexedDB`; member `document.cookie` | any | F |
| `SIZE_HTML` | `bytes.html` | over 30,000 W; over 60,000 W with the largest repeated block named | W |
| `CLASSLIST_REPEATED` | identical class attribute values longer than 40 characters | repeated bytes over 2,000 | I |
| `REPEATED_BLOCKS` | sibling elements with the same tag and class signature, each over 300 bytes | 6 or more outside a `data-andy-list` | I (W in a preset that teaches data lists) |
| `JS_COMMENT_SHARE` | comment bytes over JS bytes | over 15% | I |

#### 5.2 Visibility, links, media

| Code | Detect | Fails when | Sev |
|---|---|---|---|
| `REVEAL_JS_GATED` | CSS rule that sets `opacity:0`, `visibility:hidden` or `display:none` on selector X, and a class that restores it which appears only in a JS `classList.add`/`toggle` | no CSS-only path restores it (no animation ending visible on X, no `html[data-andy-js]` or equivalent scope on the hiding rule) | F |
| `AOS_ORPHAN` | `data-aos` or AOS stylesheet without script or init | any (repair R-1 applies; recorded) | I |
| `LINK_DEAD` | `a[href]` equal to `#`, empty, or `javascript:` | any; F when the link text matches the legal vocabulary once L1 is live | W |
| `LINK_ANCHOR_BROKEN` | `href="#id"` | no element with that id | F |
| `IMG_ALT_MISSING` | `img` without `alt` | any | W |
| `MEDIA_PLACEHOLDER_UNRESOLVED` | `asset://media/` left in HTML or CSS after resolution, or a key without a manifest request | any | F |
| `MEDIA_PROVIDER_URL` | image URL on a stock or placeholder provider host | any | F |

#### 5.3 Forms

| Code | Detect | Fails when | Sev |
|---|---|---|---|
| `FORM_UNMANAGED` | a `form` element; or two or more text-like controls (`input` of type text, email, tel, url, number, date; `textarea`; `select`) outside a platform slot; or a `submit` listener or `onsubmit` assignment in JS | any. The second condition is what snap:73a6af9b needs | F |
| `FORM_SLOT_MISSING` | manifest form id without a slot | any | F |
| `FORM_SLOT_ORPHAN` | slot id without a manifest form (includes a refused manifest) | any | F |
| `FORM_SLOT_DUPLICATED` | same slot id twice | any | F |
| `FORM_SLOT_NOT_EMPTY` | slot with child nodes | any | F |
| `FORM_SLOT_QUERIED` | JS string literals containing a slot id, the slot attribute, or a field id of the manifest used in a selector | any (seen in snap:51073759) | W |
| `FORM_MANIFEST_REPAIRED` | the parser split an oversized step | recorded | I |
| `MIXED_FORM` | a managed slot and an unmanaged form in the same artifact | any | F |

#### 5.4 Site, pages, data (active as each slice lands; registered in M1 as "not yet taught")

| Code | Detect | Fails when | Sev |
|---|---|---|---|
| `NAV_TOGGLE_CUSTOM` | JS that toggles a class or attribute on an element inside `header` or `nav`, without `data-andy-menu-toggle` | any, from P4a | W |
| `NAV_TOGGLE_NO_ARIA` | custom toggle and no `aria-expanded` in HTML or JS | any | W |
| `MIXED_MENU` | marker toggle and a custom toggle on the same control | any | F |
| `SCROLL_JS_REDUNDANT` | `scrollIntoView` or `scrollTo` bound to anchor links | any | I |
| `SITE_PAGE_ID_INVALID` / `SITE_PAGE_DUPLICATED` | `data-andy-page` values | pattern mismatch; duplicates | F |
| `SITE_PAGE_NESTED` | a page inside a page, or pages with different parents | any | F |
| `SITE_PAGE_SINGLE` | exactly one page | any | W |
| `SITE_LINK_UNKNOWN_PAGE` | `href="#/x…"` | `x` is not a page id | F |
| `SITE_PAGE_UNREACHABLE` | page with no link to it (home excluded) | any | W |
| `MIXED_ROUTING` | pages present and JS that reads `location.hash`, listens to `hashchange` or `popstate`, or toggles `hidden`/`display` on page elements | any | F |
| `DATA_LIST_UNDECLARED` | `data-andy-list` value | not a collection of the manifest | F |
| `DATA_TEMPLATE_MISSING` | list without exactly one direct `template` child | any | F |
| `DATA_FIELD_UNKNOWN` | `data-andy-field`, `data-andy-if`, `data-andy-sort`, `data-andy-where-*` | field not declared; dot path not through a `ref` or deeper than one level | F |
| `DATA_NOT_INDEXED` | sort or where on a field not marked `indexed` | any | F |
| `DATA_SEED_INVALID` | seed record against the declared fields; `ref` value without a matching key; duplicate keys | any | F |
| `MIXED_DATA` | a data list and a JS array of object literals rendered into the same container | any | W |

#### 5.5 Arcade (game preset, or the identifier `AndyArcade` / `Andy.arcade` in the parsed JS)

| Code | Detect | Fails when | Sev |
|---|---|---|---|
| `ARCADE_CONFIGURE_MISSING` | call `AndyArcade.configure(` | absent | F |
| `ARCADE_CONFIG_INVALID` | literal `touch`, `buttons`, `orientation` values | outside the contract | F |
| `TOUCH_CONTROLS_CUSTOM` | `touchstart`/`touchmove`/`touchend` listeners; elements whose id or class names a d-pad, joystick or touch button | any, unless `touch: "pointer"` | F |
| `GAMEPAD_API_USED` | `getGamepads`, `gamepadconnected` | any | F |
| `ARCADE_KEYS_INCOMPLETE` | key codes read by the game | missing any of: arrows and WASD (when the game has movement), Space, Enter, KeyP; or no `keydown` listener on `window` | W |
| `ARCADE_PAUSE_HOOK_MISSING` | `AndyArcade.on("pause"` and `"resume"` | absent | W |
| `ARCADE_NO_VISIBILITY_PAUSE` | `visibilitychange` (until `loop` exists, then covered by it) | absent | W |
| `ARCADE_FIT_MISSING` | `AndyArcade.fit(` | absent in a game that creates a 2D canvas context; not applied to engine-managed canvases | W |
| `ARCADE_SCORE_SUBMIT` | call sites of `submitScore` | zero in a game that keeps a score: W; more than one call site: I | W/I |
| `ARCADE_SAVE_NO_CATCH` | `save`/`load`/`remove` calls | not followed by `.catch` and not inside `try` with `await` | W |
| `LOOP_NO_FIXED_STEP` | `requestAnimationFrame` without an accumulator pattern; after S1, without `AndyArcade.loop` | any | W |
| `AUDIO_FILE_USED` | `audio` element, `new Audio(`, media file extensions | any | F |
| `SOUND_UNKNOWN` | literal name passed to `sfx` (S1) | not in the catalogue | F |
| `ENGINE_INVALID` | engine tags | more than one engine; p5; a version or URL other than the pinned one | F |
| `ENGINE_NO_GUARD` | engine loaded and its global never tested before use | any | W |
| `ARCADE_PAGE_CHROME` | `nav`, `footer`, `form`, `iframe`, `input`, `a[href]` not starting with `#` | any | F |
| `ARCADE_NOSCRIPT_MISSING` | `noscript` | absent | I |

#### 5.6 Badges and score

Badges follow the plan review §7.6 and read only the profile: `capabilities` (forms, site-pages,
data-lists, arcade, saves, leaderboard, sound), `sdk`, and the number of diagnostics. A version with
any F diagnostic shows "n issues" and, for versions generated under the new contract, the publish
refusals of the plan review apply (`PUBLISH_UNMANAGED_FORM`, and the equivalents for pages and
data).

`score = max(0, 100 − 15 × F − 4 × W)`, with I ignored. The score exists for the stress batch and
for the corpus report; it is not shown on the shelf.

### 6. Stress batch

**Design.** Three families × five briefs × two models × two repetitions = 60 generations, each from
a fixed brief text kept in the repository next to the corpus script.

| Family | Briefs must force | Preset |
|---|---|---|
| Multi-page site | four to six named pages, a menu, legal links, a contact form on one page | `website-multipage` (§7.6) |
| Site with data | a repeated collection of at least eight items with a category, plus a form | website or `website-multipage` |
| Arcade game | one genre per touch layout (dpad, joystick, swipe, tap, pointer), a score, progress worth saving | videogame, freerunner, game3d |

**Dynamic probes**, run in the stress harness only (headless browser, the bundle injected as in
publish), because the scanner is static:

| Probe | Pass |
|---|---|
| `BOOT_CLEAN` | no uncaught error and no `andy:refused` in the first 3 s |
| `FORM_COMPILED` | every slot contains a compiled form with the manifest's fields |
| `PAGES_SWITCH` | visiting each `#/id` shows exactly one page, sets `aria-current` and the title; back returns to the previous page |
| `LIST_RENDERS` | every list shows its seed records or its empty element, never neither |
| `GAME_RUNS` | a frame callback fires within 2 s; Enter then leaves the start screen; a synthesized P pauses |

**Pass criteria for a batch** (stated per family, n = 20 each):

| Criterion | Threshold |
|---|---|
| Artifacts with zero F diagnostics | at least 18 of 20 |
| Forms: managed slot with a valid manifest when the brief asks for a form | 20 of 20; `FORM_UNMANAGED` 0 |
| Pages: markers used, `MIXED_ROUTING` 0, `SITE_LINK_UNKNOWN_PAGE` 0 | 20 of 20 |
| Data: collection declared with seed, `MIXED_DATA` 0, `REPEATED_BLOCKS` 0 | at least 18 of 20 |
| Games: `configure` present, `TOUCH_CONTROLS_CUSTOM` 0, `ARCADE_PAGE_CHROME` 0 | 20 of 20 |
| Dynamic probes | each at least 18 of 20 |
| Median score | at least 85 |
| Median completion tokens against the baseline batch | reported, with the per-model split; no threshold in the first run |

**Runs.** Batch 0 right after M1, on today's prompt, to have a baseline produced by the same
scanner (the corpus numbers above come from a prototype). Batch 1 after the prompt changes of §4.
Then one batch per SDK slice. A failed criterion is reported with the offending artifacts; it does
not get averaged away.

---

## Part 2 — Contracts

Common rules for the three pieces, taken as given:

- One global `window.Andy`, one bundle, injected first in `<head>` (P2, C-10). Generated code never
  defines or loads it.
- Asynchronous operations reject with an `Error` carrying `code` from a closed list in
  `packages/contracts`; synchronous ones return `false`; every refusal also emits `andy:refused` on
  `document` with `{ capability, op, code }`, never values (plan review §2.4).
- The model declares, the platform decides. Generated code never sees a URL, a publish id or a
  project id.
- One artifact per version: one HTML, one CSS, one JS. None of the three contracts changes that, so
  none of them touches the version lifecycle. Changes to publish and ZIP output are listed in §10.

**Transport seam (requirement on P2).** Every capability module calls one object chosen by the
platform at delivery time and written in the runtime config
(`<script type="application/json" id="andy-config">`):

```ts
interface AndyTransport {
  id: "preview" | "shell" | "site" | "kit";
  forms: { submit(formId: string, fields: Record<string, unknown>): Promise<void> };      // rejects FORM_*
  state: { get(key: string): Promise<{ value: unknown; revision: number } | null>;
           set(key: string, value: unknown, revision?: number): Promise<{ revision: number }>;
           remove(key: string): Promise<boolean> };                                      // rejects STATE_*
  data:  { list(collection: string, query: AndyDataQuery): Promise<AndyDataPage>;
           get(collection: string, key: string): Promise<AndyRecord> };                  // rejects DATA_*
}
```

The four transports are assembled from five building blocks, each written once:
`httpForms(base)`, `httpState(base)`, `httpData(base)`, `localData(dataset)`, `shellState()`. An
operation a transport does not provide rejects with `<CAP>_UNAVAILABLE`. `prepareArtifactServices()`
receives the delivery target and writes `transport` in the config; nothing in the browser guesses
it, with the single documented exception of the kit's server probe (§9.4).

| Operation | preview (`srcdoc`) | shell (Arcade) | site (published) | kit without server | kit with server |
|---|---|---|---|---|---|
| `forms.submit`, capture | refused, visible "preview: nothing is sent" | — | `httpForms("/p/{publishId}/_pf")` | refused, visible notice | `httpForms("./_pf")` |
| forms, mailto mode | opens the mail client | — | same | same | same |
| `state.*` | `STATE_UNAVAILABLE` (as shipped) | `shellState()` | `STATE_UNAVAILABLE` until D4 | `STATE_UNAVAILABLE` | `httpState("./_pf")` |
| `data.*` | `localData(inline)` | — | `httpData("/p/{publishId}/_pf")` | `localData(file)` | `localData(file)` |
| `Andy.site`, Arcade `configure`/`fit`/`loop`/`sfx` | full | full | full | full | full |
| `submitScore` | refused event | leaderboard | refused event | refused event | refused event |

### 7. (a) `Andy.site` — pages in one document

> **Status 2026-11-30:** built on `feat/andy-site` as specified, with these differences (recorded
> in [ANDY_RUNTIME.md](../specs/ANDY_RUNTIME.md) §7): the page event is the document event
> `andy:site-page` plus `Andy.site.onPage(fn)`, because the core has no generic `Andy.on`; it also
> fires on first load with `from: null`. Two more codes, `SITE_PAGE_INVALID` (a marker that is not
> a page) and `SITE_MENU_INVALID` (a toggle that controls nothing), so a broken marker is never
> ignored silently. Anchors are added by `applyAndyRuntime` (shared by API and web), not by
> `prepareArtifactServices` alone. The module handles fragment link clicks itself, because in the
> srcdoc preview the browser resolves `#/id` against the parent page; and in that preview a hash
> change adds no history entry in Chrome, so Back is not part of the preview gate. The MOBILE MENU
> line is taught only with PAGES (multi-page presets) for now; extending it to every document
> preset, with the removal of the competing menu instructions there, is still open.

#### 7.1 Markers

```html
<header>
  <button data-andy-menu-toggle aria-controls='site-menu'>Menu</button>
  <nav id='site-menu'>
    <a href='#/home'>Home</a> <a href='#/servizi'>Servizi</a> <a href='#/contatti'>Contatti</a>
  </nav>
</header>
<main>
  <section data-andy-page='home' data-andy-title='Studio'>…</section>
  <section data-andy-page='servizi' data-andy-title='Servizi'>…</section>
  <section data-andy-page='contatti' data-andy-title='Contatti'>…<div data-pf-form-id='contact'></div></section>
</main>
<footer><a href='legal/privacy.html'>Privacy</a></footer>
```

| Marker | On | Rules |
|---|---|---|
| `data-andy-page="id"` | any sectioning element | id matches `^[a-z0-9]+(?:-[a-z0-9]+)*$`, at most 32 characters, unique; 2 to 12 pages; all pages share one parent; no page inside a page. The first in document order is the home page |
| `data-andy-title="…"` | a page element | optional, at most 80 characters. Without it the title is the text of the page's first `h1` or `h2` |
| `href="#/id"` | any `a` | navigates to page `id`. The runtime keeps `aria-current="page"` on every such link whose target is the current page, anywhere in the document |
| `data-andy-menu-toggle` + `aria-controls` | a `button` | toggles the controlled element: sets `aria-expanded` on the button and `data-andy-open` on the element; closes on Escape, on a click on a link inside it and on a page change |

There is no marker on `nav` and no automatic filling of an empty navigation: the model writes the
links (about 12 tokens per page), so that navigation exists without JS. The sticky-header marker of
the analysis is dropped from this slice: 6 of 69 artifacts used the behaviour and CSS
`position: sticky` covers it.

Header, navigation and footer stay outside the pages and are always visible.

#### 7.2 Routing

Active only when the document contains at least one `data-andy-page`.

1. **Boot.** Set `data-andy-js` on `<html>`. Read `location.hash`.
2. **Hash grammar.** `#/` + page id, optionally `/` + one more segment (reserved for record detail,
   §8.9). An empty hash or `#` means home. `Andy.site` parses with
   `^#/([a-z0-9-]+)(?:/([A-Za-z0-9_-]{1,64}))?$`.
3. **Show.** The current page loses the `hidden` attribute, every other page gets it. The bundle
   stylesheet carries `[data-andy-page][hidden]{display:none!important}` so that author CSS such as
   `display:grid` on a section cannot keep a hidden page visible.
4. **Unknown page.** `#/x` with no page `x`: the current page does not change, the hash is restored
   to the current page with `history.replaceState`, `andy:refused` is emitted with
   `SITE_PAGE_NOT_FOUND`, and `Andy.site.go()` returns `false`. No substitution of another page. On
   first load the "current page" is home, and a one-line platform notice "Pagina non trovata" (text
   by page language) is shown at the top of it until the next navigation.
5. **Plain anchors.** `#id` where the element is inside a page other than the current one: show
   that page, then scroll to the element. `#id` outside the pages or inside the current page:
   native behaviour.
6. **On every page change:** `document.title` becomes `<page title> — <site title>`, where the site
   title is the document title read at boot; focus moves to the page's first `h1` or `h2`
   (`tabindex="-1"` added if needed, `focus({ preventScroll: true })`), then the window scrolls to
   the top unless rule 5 applies; `aria-current` is updated; an open menu closes; the event
   `site:page` fires with `{ id, from }`. On first load focus is not moved.
7. **Back and forward.** One `hashchange` listener. `Andy.site.go(id)` assigns `location.hash`, so
   each navigation is one history entry. Returning to a page scrolls to its top; per-entry scroll
   restoration is out of this version.

Codes: `SITE_PAGE_NOT_FOUND`. API:

```ts
Andy.site.go(pageId: string): boolean
Andy.site.current(): string | null          // null when the document has no pages
Andy.site.pages(): Array<{ id: string; title: string }>
Andy.on("site:page", (e: { id: string; from: string | null }) => void): () => void
```

#### 7.3 Without JS

All pages are visible one under the other, in document order: nothing is hidden by default, by the
model or by the platform. To make `#/id` links work as plain anchors without JS,
`prepareArtifactServices()` inserts `<a id="/{id}" data-andy-anchor></a>` as the first child of each
page element at delivery (preview, publish, ZIP). It is a deterministic preparation step like form
compilation: nothing is stored in the version and the model writes nothing for it. With JS on, the
native jump to that anchor lands at the top of the page being shown, which is where rule 6 scrolls.

Menu CSS that stays safe without JS: the closed state is hidden only under the runtime's own flag,
`html[data-andy-js] #site-menu:not([data-andy-open])`, inside the mobile media query.

#### 7.4 Contexts

Client-only, no transport: identical in preview, published site and ZIP. The analysis states that
hash navigation works inside the `srcdoc` preview; that is a gate of the slice, not an assumption
(test: the preview iframe navigates to `#/servizi` and back).

#### 7.5 Prompt lines

Generated from the marker registry, appended to Layer B when the preset's `pageModel` is
`multi_page`. 398 characters, about 100 tokens:

```text
PAGES: each page is <section data-andy-page='id' data-andy-title='Title'>, all inside <main>; the first is the home page. Link pages with <a href='#/id'>. Header, menu and footer stay outside the pages. The platform shows one page at a time and handles title, focus, back/forward and the active link (style a[aria-current='page']): write no routing, no show/hide code, and never hide a page in CSS.
```

Menu line, for every document preset (replaces the hand-written toggle), 269 characters, about 70
tokens:

```text
MOBILE MENU: <button data-andy-menu-toggle aria-controls='site-menu'> and <nav id='site-menu'>. The platform opens and closes it. Hide the closed menu only with html[data-andy-js] #site-menu:not([data-andy-open]) inside the mobile media query; write no menu JavaScript.
```

Legal links are the plain `legal/*.html` links of slice L1 and need no line here.

#### 7.6 How a multi-page preset is defined

- `PresetOutputSpec.pageModel` already has the value `'multi_page'`, and `recommendedPageCount`
  exists. No new field.
- `buildPresetLayerFromPreset()` appends the PAGES block when `pageModel === 'multi_page'`, exactly
  as it prepends VIEWPORT MODE from `viewportModel`. The preset's `systemPromptModule` then only
  says which pages to create and what each contains.
- New catalogue entry `website-multipage`: `pageModel: 'multi_page'`, `sectionModel: 'scroll'`,
  `viewportModel: 'document_scroll'`, `recommendedPageCount: 4`; module: home, a page per main
  offer or topic, an "about" page, a contact page with the form; selection signals: several pages
  named, "pagine", a menu with distinct destinations. Skill folder
  `docs/skills/template-skills/by-template/website-multipage/`. The existing `website` preset stays
  one page.
- Presets are data: after the change, reseed (`docs/runbooks/PRESET_RESEED.md`).
- A document without that preset that contains page markers is still served by `Andy.site`
  (marker → module); the block is only about what the model is taught.

#### 7.7 Gates

DOM test per rule of §7.2; with scripts disabled every page is visible and each `#/id` link scrolls
to its page; `MIXED_ROUTING` fixture; a form slot inside a page that starts hidden compiles and
submits; the composed prompt of every other preset does not contain the PAGES block; stress batch
criteria of §6.

### 8. (b) Project records read by the site (D3b)

> **Status (2026-12-01, `feat/site-data-d3b`):** implemented as specified below, T1 plus the detail
> pages of §8.9 (PROJECT_DATA_STORE.md §9.2, ANDY_RUNTIME.md §8). Deviations, each forced by code or
> by a gap in the text:
> - **Field ids** are lowercase with underscores (`^[a-z][a-z0-9_]{0,31}$`), not kebab-case: the
>   HTML parser lowercases attribute names (`data-andy-where-<field>`) and the store's field keys
>   admit no hyphen.
> - **Seed records** are `{ key, values: [{ field, value }] }`: strict structured-output providers
>   allow no free-form keys. The flat `{ key, title, … }` is still accepted and turned into pairs.
> - **`text`** becomes a single-line store `text` (title, indexed fields) or a multi-line
>   `longtext` (others), both ≤ 2,000 characters.
> - **Conflicts:** only a retyped field (or a `table` collection) is `DATA_SCHEMA_CONFLICT`. A field
>   the instance has and the declaration does not is not a conflict (the owner may add fields); a
>   declared index the instance lacks is a `fields_added` approval; an `owner_only` instance is a
>   `made_public` approval.
> - **Examples** are imported only when the approval creates the collection.
> - **Refs:** an unexpanded ref to a missing or unpublished target reads as `null` (a draft's key is
>   never exposed); an expanded target carries its fields without its own refs.
> - **Default order** is creation order (not `-createdAt`): the in-memory dataset has no dates.
> - **Preview data** is built by an owner route (`GET /v1/projects/:id/data/preview?snapshotId=`),
>   not assembled by the workspace from several routes: one place applies the public shape.
> - **Transport:** the module registers `data` under `platform` (public route or inline dataset,
>   from the config) and exposes `core.localData(dataset)` for the kit's transport (kit step 2).
> - **Not done:** the Layer X "PROJECT DATA" line of §8.3.7.

D3a (owner side: `project_records`, instances in `project_capabilities`, data panel create and
edit, isolation suite) is being built separately. This section specifies what the generated site
declares and reads. First test scope is marked **T1**; what follows it is marked **T2** and is
specified only as far as needed not to block it.

#### 8.1 What D3b needs from D3a

| Need | Why |
|---|---|
| Instance document with `kind: "records"`, `policy`, `schemaVersion`, fields with `type`, `required`, `indexed`, `public` | as PROJECT_DATA_STORE §4.1 and §4.4 |
| A `key` per record: `^[a-z0-9]+(?:-[a-z0-9]+)*$`, at most 48 characters, unique per instance, immutable after creation | the public identifier of a record: value of a `ref`, last segment of a detail route, the id returned by public reads. The UUID `_id` is never exposed to the site |
| `status: "draft" \| "published"` | public reads return `published` only |
| A use case to create an instance from a declared schema and to bulk-create records | called by the approval step |

If D3a ships without `key`, D3b adds it; nothing else in D3a has to change.

#### 8.2 `service-manifest-v2`

```ts
{
  version: "service-manifest-v2",
  forms?: FormDefinition[],                 // 0..5, unchanged shape
  collections?: CollectionDeclaration[]     // 0..4
}                                           // at least one of the two is non-empty; otherwise null

CollectionDeclaration = {
  id: string,                               // kebab-case, ≤ 32, unique; becomes the instanceId
  label: string,                            // ≤ 60
  fields: FieldDeclaration[],               // 1..12, ids unique; "key" is reserved
  seed: SeedRecord[]                        // 0..24
}
FieldDeclaration = {
  id: string,                               // kebab-case, ≤ 32
  type: "text" | "number" | "boolean" | "date" | "enum" | "url" | "ref",
  label: string,                            // ≤ 60
  required: boolean,
  indexed: boolean,                         // at most 3 per collection; allows sort and where
  options: string[] | null,                 // enum only, 1..20
  collection: string | null                 // ref only: id of another collection of this manifest
}
SeedRecord = { key: string } & { [fieldId: string]: string | number | boolean | null }
```

- `text` is at most 2,000 characters; `date` is an ISO date or date-time; a `ref` value is the
  `key` of a record of the target collection.
- Not declarable by the model: `richtext` and `email` (owner-only types in the store), `image`
  (**T2**: needs the binding of a seed media key to a project asset), policies, quotas, retention.
- Every model-declared collection gets policy `public_read`. Every declared field is proposed as
  `public`; the owner can untick fields at approval.
- The reader accepts v1 and v2; the prompt teaches v2 only (finding C-16). Stored snapshots keep
  what they have.
- Parsing follows the forms rule: invalid collections are reported (`serviceManifestIssues`) and
  become diagnostics; the version is created. The scanner checks of §5.4 apply.

#### 8.3 Lifecycle

1. **Generation.** The model returns the manifest and the HTML markers.
2. **Commit.** The manifest is stored with the version, as today. Nothing is written to
   `project_capabilities` or `project_records`: a version has no side effects on project data.
3. **Preview.** §8.7.
4. **Publish.** For each declared collection:
   - no instance with that id: publish is refused with `409 DATA_COLLECTIONS_NOT_APPROVED`, body
     `{ collections: [{ id, label, fields, seedCount }] }`;
   - an instance exists and the declaration adds optional fields: same refusal, with
     `change: "fields_added"`;
   - an instance exists and the declaration removes or retypes a field:
     `409 DATA_SCHEMA_CONFLICT`. The live instance is never altered by a generation; the owner
     resolves it in the data panel (PROJECT_DATA_STORE §4.4);
   - an instance exists and covers the declaration: nothing to approve.
5. **Approval.** `POST /v1/projects/:projectId/data/collections/approve` with
   `{ snapshotId, collections: [{ id, publicFields: string[], importSeed: boolean }] }`, authenticated
   and double-sandboxed like every owner route. The server re-reads the manifest from the snapshot
   (the request carries ids, never schemas), creates or widens the instance, and when `importSeed`
   is true creates the seed records as `published`, `createdBy: { kind: "owner" }`, skipping keys
   that already exist. Then the client repeats the publish.
6. **Later generations.** The seed of a collection that already has an instance is never imported
   again. The publish response says so (`seedIgnored: [{ id, existingRecords }]`); it is not
   silent. From then on the records are edited only in the data panel.
7. **Later turns.** Layer X (grounded data) gains a "PROJECT DATA" line per bound collection, about
   15 tokens each: `events(title, date, category→categories; sort: date)`, so that the model reuses
   the collection.

The site never writes records (PROJECT_DATA_STORE §5; D5).

#### 8.4 Public read

```text
GET /p/{publishId}/_pf/data/{collectionId}
      ?limit=12&sort=-date&cursor=…&where.category=escursioni&expand=category
GET /p/{publishId}/_pf/data/{collectionId}/{key}?expand=category
```

Checks, in order, mirroring the form submit route (FORMS_CAPTURE.md):

1. Rate limit per IP and per publish id → `429`.
2. Host rule of the sites origin (`decideSiteRequest`) → `403 DATA_SITE_HOST_REFUSED`.
3. Live deployment from the publish id; owner exists and is not blocked; project belongs to the
   deployment's user → `404` / `403` as for forms.
4. The **deployed snapshot's manifest** declares `collectionId` → else `404 DATA_COLLECTION_NOT_FOUND`.
   A site reads only the collections its own deployed version declares.
5. The instance exists with policy `public_read` → else `404 DATA_COLLECTION_NOT_FOUND`.
6. Query validation → `400 DATA_QUERY_INVALID`: `limit` 1..50 (default 20); `sort` is an indexed
   field, optionally prefixed by `-`, default `-createdAt`; every `where.<field>` names an indexed
   field and is an equality on one value; `expand` names `ref` fields, at most two; `cursor` is
   opaque.
7. Read with the full scope `{ ownerUserId, projectId, instanceId }` taken from the deployment,
   `status: "published"`, projected to `public` fields.

Response: `{ items: [{ key, …public fields, <refField>: { key, …public fields } }], next: string | null }`.
A `ref` that is not expanded is returned as the target's key. An expanded `ref` whose target is
missing or unpublished is `null`. Expansion is one level, never recursive. `Cache-Control: no-store`
in the first version.

On subdomain addresses the site vhost must forward the new path (the allow-list admits only the
form submit today): the install templates change in the same slice.

#### 8.5 Markers

```html
<div data-andy-list='events' data-andy-sort='date' data-andy-limit='12' data-andy-where-category='escursioni'>
  <template>
    <article class='card'>
      <h3 data-andy-field='title'></h3>
      <time data-andy-field='date'></time>
      <span data-andy-field='category.label'></span>
      <a data-andy-field='link'>Dettagli</a>
      <p data-andy-if='sold-out'>Posti esauriti</p>
    </article>
  </template>
  <p data-andy-empty hidden>Nessun evento in programma.</p>
</div>
```

| Marker | Meaning |
|---|---|
| `data-andy-list="collection"` | container. Exactly one direct `<template>` child; optional `[data-andy-empty]` direct child |
| `data-andy-sort="field"` or `"-field"` | indexed field |
| `data-andy-limit="n"` | 1..50 |
| `data-andy-where-<field>="value"` | equality on an indexed field. Inside a template, the value `{key}` means the key of the record being rendered (§8.6) |
| `data-andy-field="field"` or `"ref.field"` | fills the element: `textContent` for text, enum and number (number through `Intl.NumberFormat` of the page language); `datetime` plus localised text on `<time>` for date; `href` on `<a>` for url (the link text stays the author's); never `innerHTML` |
| `data-andy-if="field"` | the element is removed when the field is empty, `false` or `null` |

Rendering: the runtime sets `aria-busy="true"`, reads through the transport, appends one clone of
the template per record after the template, removes `hidden` from `[data-andy-empty]` when there are
none, then clears `aria-busy`. A dot path adds the `expand` automatically.

On failure the container shows a one-line platform notice ("Contenuti non disponibili", by page
language), `data-andy-state="error"` is set on it, and `andy:refused` is emitted with the code. An
error is never rendered as an empty list.

Without JS a list shows nothing: records are read at run time. This is the stated limit of the
approach (search indexing is not a goal); the "visible without JS" rule of Layer A gets one
sentence of exception for data lists.

#### 8.6 Relations

One relation type: a `ref` field pointing to another collection of the same project. Three uses,
all in **T1**:

1. **Filter by a parent:** `data-andy-where-category='escursioni'`.
2. **Show a field of the parent:** `data-andy-field='category.label'` (one level).
3. **Parent with its children:** a list inside the template of another list, with `{key}`:

```html
<div data-andy-list='categories' data-andy-sort='order'>
  <template>
    <section>
      <h2 data-andy-field='label'></h2>
      <div data-andy-list='dishes' data-andy-where-category='{key}' data-andy-sort='name'>
        <template><p><b data-andy-field='name'></b> <span data-andy-field='price'></span></p></template>
      </div>
    </section>
  </template>
</div>
```

One level of nesting. The inner list issues one read per parent record, so the outer list is capped
at 12 parents when it contains a nested list (`ANDY_VALUE_INVALID` beyond that).

Not in T1: many-to-many, reverse counts, interactive filter buttons (the model can write a filter
with `Andy.data.list()` in a few lines until a marker exists), search.

#### 8.7 Preview

The preview uses the `preview` transport with `localData(inline)`. The workspace, which holds the
owner's session, builds the dataset when it builds the preview document and writes it in the
runtime config:

- collection **without** an instance in the project → the seed of the previewed version's manifest;
  the list container gets `data-andy-source="seed"` and the workspace shows "dati di esempio, non
  ancora approvati";
- collection **with** an instance → the owner's records read through the existing owner data
  routes, published and draft, drafts marked with `data-andy-draft` on their clone.

No message bridge and no new write path. `localData` applies `where`, `sort`, `limit`, `expand` and
the cursor in memory with the same semantics as the public route; one contract test runs the same
query table against both implementations.

#### 8.8 JS API

```ts
type AndyRecord = { key: string; [field: string]: unknown };
type AndyDataQuery = { where?: Record<string, string | number | boolean>; sort?: string;
                       limit?: number; cursor?: string; expand?: string[] };
Andy.data.list(collection: string, query?: AndyDataQuery): Promise<{ items: AndyRecord[]; next: string | null }>
Andy.data.get(collection: string, key: string): Promise<AndyRecord>
```

Codes: `DATA_UNAVAILABLE` (no transport for data here, or network failure),
`DATA_COLLECTION_NOT_FOUND`, `DATA_RECORD_NOT_FOUND`, `DATA_QUERY_INVALID`. The spec line
`Andy.records.list("posts")` in PROJECT_DATA_STORE §7 is renamed in the D3b change (C-17).

#### 8.9 Detail pages (T2, where pages and records meet)

A page element with `data-andy-record="collection"` shows one record: on the route `#/{pageId}/{key}`
the runtime reads the record and fills the `data-andy-field` elements inside that page. An
`<a data-andy-link="pageId">` inside a list template gets `href="#/{pageId}/{key}"`. A missing
record rejects with `DATA_RECORD_NOT_FOUND` and the page shows the platform notice. This is the only
coupling between §7 and §8, and the reason the hash grammar reserves a second segment.

#### 8.10 Prompt lines

Generated from the registry, added to Layer V (it is service contract text). 853 characters, about
215 tokens:

```text
DATA LISTS: repeated content the owner will edit (events, products, team, menu, news) is data, not markup. Do not write the items in HTML or in a JS array. Declare each collection in serviceManifest.collections: { id, label, fields: [{ id, type: text|number|boolean|date|enum|url|ref, label, required, indexed, options, collection }], seed: [{ key, ...values }] } (max 4 collections, 12 fields, 24 seed records; a ref value is the key of a record of the other collection). In HTML: <div data-andy-list='events' data-andy-sort='date' data-andy-limit='12'><template>one item, with <h3 data-andy-field='title'></h3> <span data-andy-field='category.label'></span></template><p data-andy-empty hidden>…</p></div>. Filter with data-andy-where-<field>='value' (indexed fields only); a list inside a template may use '{key}' to show the children of that record.
```

#### 8.11 Gates

Drafts and non-public fields never returned (negative tests on the public route); a collection not
declared by the deployed version is `404` even if it exists in the project; cross-project read
fails (isolation suite); `localData` and the public route agree on the query table; approval is
idempotent and never overwrites an existing record; the seed is ignored, and reported, on a bound
collection; publish refuses with the two codes above; vhost rule present in the install templates;
stress criteria of §6.

### 9. (c) Export kit

> **Status (2026-11-30, `feat/export-kit`):** kit step 1 implemented (EXPORT_AND_PUBLISH_SPEC
> §B1.7). Deviations from this contract, all keeping what P2 shipped: the seam is P2's per-capability
> `core.registerTransport(capability, name, …)` with the transport named in the `data-andy-config`
> attribute, not an `AndyTransport` object in `<script id="andy-config">`; the kit transport is the
> module `kit-transport` (forms and state; `data` comes with D3b), carried in every bundle with capture
> forms or the Arcade so the bundle bytes equal the publish; the dump files keep the data dump's
> names (`data/forms.json`, `data/arcade_saves.json`, not `form_submissions.json` /
> `project_state.json`); the ZIP has no `{project-slug}/` top folder (README, `site/`, `data/`,
> `server/` at its root); `server/site.json` carries the capture forms and the privacy notice version.
> Not done: the `mongoimport` round trip of a second ZIP (no MongoDB tools in the test environment) and
> `andy-data.js` (kit step 2, with D3b).

#### 9.1 Goal

A ZIP that works on its own in three ways, with the same runtime bundle as the published site:
opened from disk, uploaded to any static host, or served by the small server it contains. What
needs a server says so when there is none; nothing pretends.

#### 9.2 ZIP layout

```text
{project-slug}/
├── README.md
├── site/                          ← the web root: the only folder to upload to a static host
│   ├── index.html                 ← same prepared HTML as publish, config target "kit"
│   ├── style.css  script.js
│   ├── pf-runtime.<hash12>.js     ← byte-identical to the bundle of a publish of this version
│   ├── pf-runtime.<hash12>.css    ← when the plan needs it
│   ├── andy-data.js               ← public records, when the version declares collections (§9.5)
│   ├── legal/…                    ← from L1
│   └── assets/, media/            ← as today
├── data/                          ← private: never under a web root
│   ├── <capability>.json          ← existing dump, one Extended JSON document per line
│   ├── manifest.json  README.md
└── server/
    ├── server.mjs                 ← optional standalone server, Node ≥ 18, no dependencies
    └── site.json                  ← form definitions and limits of this version; no secrets
```

Two changes against today's layout, both deliberate:

- The site moves into `site/`. Today `index.html` and `data/` are siblings under one root, so
  uploading the extracted ZIP to a host also publishes the data dump, which may hold form
  submissions. With the split, the folder to upload contains nothing private.
- `data/` is included whenever the version has forms or Arcade saves and the owner accepted the
  data responsibility declaration (unchanged rule, B1.6). Without the declaration the folder holds
  only empty files and the server creates lines as they arrive.

#### 9.3 Runtime in the kit

`prepareArtifactServices({ target: "zip" })` resolves the same plan as publish (plan parity is
already a P2 gate) and writes `{ "transport": "kit", "exportedAt": "…", "forms": { "mode": … } }` in
`andy-config`. The bundle file is the same bytes; only the config differs.

#### 9.4 The kit transport

- **Data** always comes from `site/andy-data.js` through `localData(file)`: one read path, with or
  without the server.
- **Forms and state** use `httpForms("./_pf")` and `httpState("./_pf")` when the kit server is
  present, and refuse otherwise.
- **Server presence** is established once at boot: if `location.protocol` is `file:` there is no
  server; otherwise one `GET ./_pf/health`, and the server is present only if the answer is
  `200` with `{ "andyKit": 1 }`. The result is fixed for the page's life, logged once with
  `console.info`, and readable as `Andy.capabilities`. This probe is the one place where the browser
  discovers something the platform could not write in the config (the same ZIP must serve both
  uses). It selects between "works" and "refused with a visible notice", never between two
  implementations of the same behaviour.

| | Opened from disk, or static host | With `server/server.mjs` |
|---|---|---|
| Pages, menu, UI, Arcade controls, fit, loop, sounds | work | work |
| Data lists | frozen copy, export date available as `Andy.capabilities.data.exportedAt` | same frozen copy |
| Form, mailto mode | opens the mail client | same |
| Form, capture mode | the form is rendered; submit is refused before any network call; visible text "Questo modulo salva i dati solo sul sito pubblicato o con il server incluso"; code `FORM_UNAVAILABLE` | stored as a line of `data/form_submissions.json`; success shown only after `201` |
| Arcade saves | reject `STATE_UNAVAILABLE`; the game plays on (the prompt already requires `.catch`) | stored in `data/project_state.json`, per browser |
| Leaderboard | `submitScore` does nothing and emits the refusal event | same (not in kit v1) |

#### 9.5 `andy-data.js`

```js
Andy.__kitData({ exportedAt: "2026-11-30T17:00:00.000Z", collections: {
  events: [ { "_id": "…", "key": "…", "createdAt": { "$date": "…" }, "data": { … } } ]
} });
```

The documents have the shape of the dump lines, restricted to `published` records and `public`
fields, at most `PROJECT_DATA_EXPORT_MAX_RECORDS` per collection (truncation stated in the README
and in the file). It is a script and not a JSON file for two reasons: a page opened from disk cannot
`fetch()` a local file, and the full dump holds drafts and non-public fields that must not sit in
the web root. The private `data/project_records.json` remains the complete dump for `mongoimport`.
Public published records need no data responsibility declaration: they are the content of the site.

#### 9.6 The standalone server

One file, `server/server.mjs`, generated from a template kept in the repository and versioned with
the runtime. Built-ins only: `node:http`, `node:fs`, `node:path`, `node:crypto`, `node:url`.

```text
node server/server.mjs [--port 8080] [--host 127.0.0.1]
```

| Route | Behaviour |
|---|---|
| `GET /_pf/health` | `{ "andyKit": 1, "version": "…", "forms": ["contact"], "state": true }` |
| `POST /_pf/forms/{formId}/submit` | same envelope as the platform (`{ fields, hp }`). Checks in order: `Content-Type` JSON else `415`; body ≤ 16 KB else `413`; `Origin` or `Referer` host equals `Host` else `403 FORM_ORIGIN_REFUSED`; per-IP limit 20 per 10 minutes in memory else `429`; honeypot filled → `202`, nothing stored; `formId` in `site.json` else `404 FORM_NOT_FOUND`; fields validated against the definition else `400 FORM_SUBMISSION_INVALID` with `issues`; append `{ "_id": uuid, "groupId": formId, "createdAt": { "$date": … }, "data": { fields } }` as one line to `data/form_submissions.json` → `201 { "ok": true }`. A write error → `503`; the form shows the error state |
| `GET` / `PUT` / `DELETE /_pf/state/{key}` | subject from the cookie `andy_kit_visitor` (16 random bytes, `HttpOnly; SameSite=Strict; Path=/`, set on first use), stored only as `visitor:<sha256>`. Same limits and codes as the platform: key pattern, 64 KB (`STATE_VALUE_TOO_LARGE`), 20 keys (`STATE_KEY_LIMIT`), revision check (`STATE_REVISION_STALE`). Kept in memory, loaded from `data/project_state.json` at start, written back as lines through a temporary file and an atomic rename |
| anything else | static file from `site/` only; path traversal refused; `data/` and `server/` are never served; `index.html` for `/` |

Not in the server: TLS, accounts, an admin page, e-mail, record editing, the leaderboard. Logs: one
line per request with method, path, status and duration; never a field value.

**One validator.** The field validation used by `SubmitPublishedForm` moves to a dependency-free
pure function in `packages/contracts`; the server template embeds its compiled source at build time.
A contract test runs one table of valid and invalid submissions against both. The kit must not
carry a second, hand-copied validator.

The cookie-based subject is acceptable in the kit because the kit runs on the owner's own origin,
which is the condition PROJECT_DATA_STORE §2.7 sets for visitor credentials. It is not a preview of
D4 and shares no code path with the platform's future visitor tokens.

#### 9.7 README of the ZIP

Generated, in the page language, plain text. Sections, in this order:

1. **What is in the package:** the three folders and what each is for, in three lines.
2. **Open it:** double-click `site/index.html`. What works and what is refused offline, as a list
   computed from the runtime plan of this version (for example "the contact form: needs the server";
   "the saves of the game: need the server").
3. **Put it online as it is:** upload the content of `site/` only. Never upload `data/` or
   `server/` to a public folder.
4. **Run it with forms and saves:** Node 18 or later, the command above, the address to open.
   Submissions arrive in `data/form_submissions.json`, one per line; saves in
   `data/project_state.json`. To expose it on the internet put it behind a reverse proxy with HTTPS
   and start it with `--host 0.0.0.0`; keep a backup of `data/`.
5. **The data:** the export date; the list frozen in `site/andy-data.js` is a copy and does not
   update; `mongoimport` commands (existing text).
6. **Responsibility:** the existing declaration text. One added paragraph: outside the platform the
   owner is also the operator of the service, so the pages under `site/legal/` describe a setup
   that no longer applies and must be revised before the site goes public.

#### 9.8 Build and test order of the kit

The kit does not wait for pages or records.

- **Kit step 1 (after P2):** layout, bundle in the ZIP, kit transport, server with forms and state,
  README. Test fixtures: a site with one capture form and one mailto form; a v3 Arcade game that
  saves. Gates: bundle bytes equal to publish; from disk the form refuses with its notice and makes
  no request; with the server one submit appends one line and a second identical ZIP imports it with
  `mongoimport`; a save survives a reload and a second browser does not see it; stale revision
  refused; `data/` and `server/` return `404` over HTTP; the validator contract table; the server
  file has no `import` outside `node:` built-ins.
- **Pages** need nothing from the kit: `Andy.site` is client-only and already in the bundle. The
  kit gate is one more fixture.
- **Kit step 2 (with D3b):** one exporter step that writes `andy-data.js`, and the same `localData`
  block the preview uses. No change to the server, the layout or the transport.

### 10. Dependency order

```text
M1 scanner ──► stress batch 0 (baseline)
     │
R0 ──┴─► P2 core + bundle + transport seam ──┬─► kit step 1 (forms, Arcade) ──┐
                                             ├─► (a) Andy.site pages ─────────┤─► stress batch per slice
D3a owner records ───────────────────────────┴─► (b) D3b site records ─► kit step 2 (data)
                                                        ▲
                                                 (a) only for detail pages (T2)
```

| Piece | Needs | Blocks | Note |
|---|---|---|---|
| M1 scanner | nothing | publish gates for new-contract versions; stress scoring | registers the markers of later slices as "not yet taught", so no later slice changes the scanner's shape |
| P2 core and bundle | R0, M1 | kit, (a), (b) | must expose the transport seam, the config element and the `<head>` injection described above; otherwise each later piece adds its own |
| D3a | nothing | (b) | must provide the record `key` (§8.1) or accept that (b) adds it |
| Kit step 1 | P2 | — | independent of (a) and (b); testable with forms and Arcade alone |
| (a) pages | P2 | detail pages of (b) | client-only; no AL proposal |
| (b) D3b, T1 | P2, D3a | kit step 2 | needs the vhost rule; AL-P point (e) for the frozen copy |
| Kit step 2 | (b), kit step 1 | — | one exporter step |
| Stress batch | M1 | — | batch 0 before any prompt change; one batch after §4; one per slice |

Additions to the AL proposal "AL-P" of the plan review, to be decided with it before P2 merges:
(b′) the ZIP layout changes to `site/`, `data/`, `server/`; (c′) the ZIP contains an optional
standalone server and its `site.json`; (e) is confirmed as `site/andy-data.js`. Unchanged and to be
restated there: versions stay immutable, there is no new save path, and no generation writes
project data.

### 11. Open points for the owner

- **O-1. Tailwind.** K-1 cannot be fixed by wording: with the CDN build, repeated class lists cannot
  be factored without the vanilla CSS the base rule forbids. Either Tailwind becomes "only on
  request" (vanilla CSS by default), or the "never both" rule is dropped and a component class in
  `artifacts.css` is required for any block repeated four times or more. The first is the smaller
  prompt.
- **O-2. Follow-up turns (§3.5).** Whole artifact in context now, and a separate proposal for
  patch-based follow-ups — or the proposal first.
- **O-3. Alpine, GSAP, Chart.js in the catalogue.** Used 0 times in 46 recent generations. Decision
  2 covers AOS, Swiper and GLightbox explicitly; these three are not mentioned.
- **O-4. ZIP layout.** `site/` + `data/` + `server/` changes what existing users of the ZIP export
  find inside it.

---

## Appendix A — Method

### A.1 Prompt composition

A throwaway script (not versioned) imported `composeSystemPromptWithLayers`,
`buildPresetLayerFromPreset`, `PRESET_CATALOG`, `DEFAULT_PRE_PROMPT`, `buildOutputBudgetPolicy` and
`resolveFilesystemTemplateSkills` from this worktree and ran under `tsx` with placeholder values for
the three required environment variables. No production file was changed. Section sizes were taken
by splitting each layer on its headings; cross-layer repetition by matching one pattern per
instruction, line by line.

### A.2 Database, read-only

All queries ran inside the API container of the beta server with `find` and `aggregate` only; no
environment variable was printed and nothing was written. Seven scripts (not versioned):

| Script | Returns |
|---|---|
| r1 | collection counts; key names of one snapshot; snapshots per day |
| r2 | key names of the log collections; status counts |
| r3 | artifacts and non-personal metadata of the six snapshots created since 2026-11-28 (the user message and the pre-prompt excluded); per-layer sizes; booleans on the escape examples |
| r4 | key names of one conversation; failed prompt executions (task, model, error class); token averages per task and month; execution log events of 2026-11-30 |
| r5 | numbers and booleans only, computed in the container on 79 raw model responses: lengths, parse result, quote counts, comment counts, indentation, manifest shape, lengths of the messages sent |
| r6 | platform-authored prompt text of two snapshots (style layer, model template) to read how Layer C is built; headings and lengths of sent messages. The brief text was read to understand the layer and is not reproduced |
| r7 | booleans and lengths: brief repeated in the system prompt, duplicates in history, truncation marker |

The corpus of the analysis (198 snapshots) was reused from its export; the union is 203 snapshots.

### A.3 Measures and limits

- **Characters per token:** total characters of the messages sent divided by the provider's prompt
  tokens, 38 turns: median 3.94, by model 3.74–4.24.
- **Hidden share of completion tokens:** `1 − (raw response characters / 3.3) / completion tokens`,
  an estimate; 3.3 is the ratio of the one model whose raw length matches its completion count.
- **Scanner prototype:** regular expressions over HTML, CSS and JS, written for this review. It is
  the specification of §5 only in intent; the real scanner parses. Known weak spots: "game by
  content" also catches sites with a canvas widget (22 games by content against 18 by preset);
  `REVEAL_JS_GATED` is approximated by the co-occurrence of an `opacity:0` rule, an observer and a
  class added from JS.
- **Cohort C3 has five generations**, Layer V three. Rates from them are examples, not statistics.
- **One model dominates** the recent cohort (35 of 46). Per-model conclusions are not drawn.
- Not measured: visual quality, and therefore whether the generic visual skills earn their tokens.
  The proposal to merge them (M-5) rests on their overlap, not on a measured effect; the stress
  batch should include a blind comparison before they are cut further.
