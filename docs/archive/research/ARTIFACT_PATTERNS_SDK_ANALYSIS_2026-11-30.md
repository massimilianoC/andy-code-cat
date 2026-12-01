# Pattern ricorrenti negli artifact e SDK di piattaforma — analisi

> **Archived on 2026-12-01 — historical, not current.** Preparatory analysis (written in Italian); its conclusions are reviewed and specified in English. Read instead: [research/SDK_PLAN_REVIEW_2026-11-30.md](../../research/SDK_PLAN_REVIEW_2026-11-30.md), [specs/ANDY_RUNTIME.md](../../specs/ANDY_RUNTIME.md).

> **Data:** 2026-11-30
> **Base:** `develop@3a0a17a` (release 2026.11.30.3) per il codice; database del server beta per gli artifact (sola lettura, vedi Appendice A).
> **Costruisce su:** [PLATFORM_DATA_SDK_ANALYSIS_2026-11-27.md](PLATFORM_DATA_SDK_ANALYSIS_2026-11-27.md)
> (runtime unico `window.Andy`, gateway pubblico, F0–F3 multipagina) e
> [PROJECT_DATA_STORE.md](../../specs/PROJECT_DATA_STORE.md) (D0–D5). Quei documenti dicono *come*
> costruire lo strato dati e il runtime; questo dice *che cosa* deve coprire l'SDK, misurandolo
> sugli artifact prodotti davvero.
> **Metodo in breve:** 198 snapshot dei 69 progetti che hanno almeno una versione (83 progetti in tutto sul server beta), di cui 69
> attivi, 40 pubblicati e 44 generati con la pipeline attuale (settembre–novembre). Rilevazione
> euristica (regex e scomposizione dei blocchi JS), più lettura manuale di 12 artifact. I numeri
> di dimensione sono stime: il metodo e i limiti sono nell'Appendice A.
> **Riferimenti agli artifact:** `snap:` = primi 8 caratteri dell'id snapshot, `pub:` = publishId.
> Nessun nome, slug, email o valore di form è riportato.

> **Stato al 2026-11-30 (dopo l'analisi):** P3 = D2 è stato rilasciato in 2026.11.30.5
> (`AndyArcade.save/load/remove`, ARCADE_SDK.md "Saves") con una differenza rispetto a §3.7–3.8:
> le operazioni **rifiutano la promise** con `error.code` (`STATE_*`) invece di risolvere
> `{ ok: false, code }`. L'armonizzazione degli errori va decisa con il core `window.Andy` (P2).
> Le domande Q1–Q9 sono aperte.

---

## 1. Sintesi (per il proprietario)

1. **Nessun form generato consegna dati.** 31 artifact attivi su 69 hanno un form: 29 mostrano un successo finto, 2 non hanno gestore; slot di piattaforma usati: 0; `form_submissions` = 0. Layer V entra solo col preset `form` o con i form già attivati (0 progetti su 83).
2. **Navigazione rifatta ogni volta, spesso male:** 13 menu mobile a mano (9 senza `aria-expanded`, 5 non si chiudono al click); 27/69 artifact con link morti `href="#"` (81), soprattutto privacy, termini, social e pagine che non esistono: è la domanda di D3 e di pagine legali di piattaforma.
3. **Giochi:** tutti i 13 giochi attivi gestiscono l'input da sé (l'SDK v2 è arrivato dopo); 1 invia il punteggio, 0 salvano, 2 usano il passo fisso. Audio (~130 righe), loop e salvataggi sono i blocchi standard ancora scoperti.
4. **Le istruzioni si contraddicono:** Layer A ("stato solo in memoria", "disegna controlli") contro il modulo Arcade ("best in localStorage", "mai controlli touch"); la skill form ("funziona senza backend") contro Layer V.
5. **Risparmio stimato:** ~1.200–1.600 token di output per sito con form (15–20%), ~2.000 per gioco (~11%). Il valore principale è la correttezza: form che consegnano, menu accessibili, pagine vere, punteggi e salvataggi collegati.
6. **Raccomandazione:** un solo `window.Andy`, dichiarativo (`data-andy-*` + manifest) per i siti, imperativo solo per giochi e dati. Ordine: P0 pulizia del prompt (½ giorno) → P1 form sempre dichiarati, che dicono "non attivo" invece di fingere → P2/P3 core + Arcade + salvataggi (D2) → P4/P5 `Andy.site`, `Andy.ui`, `Andy.data` (D3).

## 2. Inventario dei pattern

### 2.1 Campione

| Insieme | n | Note |
|---|---|---|
| Snapshot totali | 198 | 2026-04-09 → 2026-11-30, 69 progetti |
| Attivi (uno per progetto) | 69 | website 17, landing 14, senza preset 14, videogame 8, slideshow 4, a4poster 3, infographic 2, freerunner 2, neutral 2, form 1, interactive-story 1, vr-aframe 1 |
| Pubblicati (`site_deployments` live) | 40 | tutti `index.html + style.css + script.js`; **nessuno contiene un file `pf-*`** |
| Pipeline attuale (≥ 2026-09-01) | 44 | videogame 15, website 15, landing 7, freerunner 2, form 2, altri 3 |
| Giochi (preset gioco o rAF+score) attivi | 13 | 1 usa `AndyArcade` (prima della v2) |

Token di output mediani (`finishReason: stop`): sito 7.721 (artifact mediano 23 KB), gioco
18.401 (47 KB, di cui JS 26 KB).

### 2.2 Tabella

Frequenze sugli **attivi (n=69)**; tra parentesi sui **recenti (n=44)** quando la differenza è
utile. "Dimensione" = righe JS attribuite al pattern per file (mediana), dove misurabile.

| # | Pattern | Frequenza | Dimensione tipica | Gestione oggi | Difetti osservati | Riferimenti |
|---|---|---|---|---|---|---|
| F1 | Form contatto/lead + validazione + invio | 31/69 artifact, 32 form (recenti: 25/44 con submit custom) | markup del form 2,2 KB mediana (max 8,1 KB); JS 22–30 righe + helper di errore (stima per difetto) | **100% custom**; slot di piattaforma 0 | 29 successo finto (`setTimeout` + messaggio), 2 senza gestore, 0 chiamate di rete in **tutti** i 198 snapshot; 12 `novalidate`, 10 con regex email propria; checkbox consenso solo in 10/31; `form_submissions` = 0 | pub:6ae309a1, pub:24e49ba1, pub:149331a9, pub:ea5143af; senza gestore pub:b5d917da, pub:70a8faf5 |
| F2 | Wizard a step (avanti/indietro, progress) | 11/69 (6/44) | 30–60 righe, stato in memoria | custom | stato e validazione per step riscritti ogni volta; il runtime form li fa già (`data-pf-step`, `browserRuntimeAssets.ts:66-96`) | pub:3e54d293, pub:9327d670, pub:01e832a9 |
| N1 | Header + menu mobile (hamburger) | `<nav>` in 36/69; toggle JS in 13/69 (3 con Alpine) | 18–24 righe | custom | 9/13 senza `aria-expanded`, 5/13 non chiudono al click su un link, 0/13 chiudono con Escape | pub:6ae309a1, pub:45641170, pub:149331a9, snap:22324948 |
| N2 | Smooth scroll in JS | 18/69 (16/44) | 10–20 righe | custom | ridondante: `scroll-behavior: smooth` è già nel CSS in 25/69 | snap:0872334b, pub:3e54d293, pub:d930eef0 |
| N3 | Header che cambia allo scroll | 6/69 | ~10 righe | custom | listener `scroll` senza throttling | pub:ea5143af, pub:149331a9, pub:70a8faf5 |
| N4 | Link a pagine inesistenti | 27/69 con `href="#"` (81 link) | — | nessuna | privacy policy 11, termini 8, social 17, pagine istituzionali 12 (blog, team, carriere, chi siamo, documentazione); 1 ancora rotta (`#contact` senza id, pub:e19f3ba8) | 27 artifact; dettaglio in Appendice C |
| U1 | Reveal allo scroll | IntersectionObserver 13/69, AOS usato 6 (caricato 8), GSAP 10 | 12–14 righe | custom + CDN | rischio contenuto invisibile: Layer A ci spende 1,7 KB (`systemPromptLayers.ts:308-314`), Layer E altri 1,8 KB (coppie atomiche AOS/Swiper/GLightbox) | pub:6ae309a1, pub:ea5143af, pub:01e832a9 |
| U2 | Modale / lightbox / overlay | 8/69 (18/44, inclusi overlay dei giochi) | 23–54 righe | custom | 0/5 modali chiudono con Escape, 0 usano `<dialog>`, 2/5 gestiscono il focus | pub:f28c48f2, pub:0f9ecac6, pub:312a6785 |
| U3 | Toast / notifica | 9/69 (12/44) | ~30 righe | custom | spesso usato per il finto "inviato!" del form | pub:13bdffc3, pub:6baac354, pub:8bf1e6ad |
| U4 | Tab / filtri / accordion | tab 1, filtri 3, accordion JS 1; `<details>` nativo 15/69 | 11–29 righe | custom / nativo | `<details>` funziona bene: Layer A lo consiglia e i modelli lo usano | pub:8bf1e6ad, pub:a92ec46d |
| U5 | Carosello / slider | 2/69; navigazione slide in tutti e 4 gli slideshow (59 righe mediana) | 16–60 righe | custom | ogni deck riscrive tastiera, swipe e contatore | snap:5a62b5dc, pub:cb62d114, pub:e8bdc514 |
| U6 | Contatori, anno corrente, back-to-top, countdown, copia negli appunti | 2–4 ciascuno | 5–40 righe | custom | piccoli, ma sempre riscritti | pub:f28c48f2, snap:3d12e0b7, pub:0a90a531 |
| U7 | Icone Lucide (`createIcons()` in JS) | 32/69 | 1–3 righe + CDN | CDN | dipendenza CDN sul percorso critico; fuori dallo scope dell'SDK (§4.4) | — |
| G1 | Input tastiera (tabella KEYS, keydown/keyup) | 10/13 giochi (gli altri 3 solo pointer o bottoni) | 15–60 righe (spesso dentro funzioni miste) | custom | WASD in 4/13, P per la pausa in 2/13 (il contratto Arcade li richiede) | pub:13bdffc3, pub:64be1028, pub:326d8bc9 |
| G2 | Controlli touch / bottoni a schermo | bottoni disegnati 7/13, listener touch propri 4/13, pointer 8/13 | 5–55 righe | custom (SDK v2 dal 28-11) | duplicati dell'SDK; la skill `game-input-and-loop` li chiede ancora (`game-input-and-loop.md:23-24`) | pub:64be1028, pub:8bf1e6ad, pub:ce7cfe1d, pub:24a8cf77 |
| G3 | Ridimensionamento / adattamento canvas | 12/69 | 6–28 righe | custom (SDK `fit` dal 28-11) | crop o canvas fisso | pub:13bdffc3, pub:326d8bc9 |
| G4 | Game loop | rAF in 22/69; passo fisso solo 2/13 giochi | 10–47 righe | custom | dt variabile in 8/13, nessun dt in 3/13 (velocità legata al frame rate), nonostante la regola "fixed 1/60 s" | pub:24a8cf77, pub:f60e7b1a (passo fisso) |
| G5 | Schermate start/pausa/game over, macchina a stati | 12/13 | 33 righe mediana (fino a 448) | custom | pausa su `visibilitychange` solo in 1/13 | pub:326d8bc9, pub:f60e7b1a |
| G6 | Audio procedurale (WebAudio/ZzFX) | 6/69 attivi; 9/17 giochi recenti | ~130 righe mediana nei recenti | custom | `resume()` sul primo input mancante in 1/6 (l'SDK v2 ora lo fa) | pub:64be1028, pub:326d8bc9, pub:24a8cf77, pub:f60e7b1a |
| G7 | Particelle, screen shake, popup punteggio | particelle 11, shake 8 | 16–144 righe | custom | è "game feel": parte creativa, resta al modello | pub:326d8bc9, pub:0a90a531 |
| G8 | Punteggio → leaderboard | 1/13 chiama `submitScore` | 1 riga | SDK | `leaderboard_scores` = 3 documenti in tutto; la copia pubblicata di pub:f60e7b1a chiama `submitScore` ma non ha il runtime (pubblicata il 25-11, prima dell'iniezione al publish, `59fa285`) | pub:f60e7b1a |
| G9 | Best locale / salvataggi / progressi | 0/13 (localStorage in 1 snapshot su 198, senza try/catch) | — | nessuna | il modulo Arcade chiede il best in localStorage, Layer A e la skill lo vietano | snap:b3aedad0 |
| D1 | Contenuti "tipo dati" in JS (catalogo, carrello, prenotazioni, CRM demo, quiz) | array renderizzati 2, carrello 2, prenotazioni 5, CRM demo 1 | 20–100 righe | dati inventati in memoria | nessuna persistenza possibile; tutto si perde al reload | snap:41dd5889, snap:f028802f, pub:0a90a531 |
| I1 | Cambio lingua (tabella traduzioni) | 1/69 | ~60 righe + tabella | custom | coperto da I18N_ARTIFACTS_SPEC, non dall'SDK | pub:9327d670 |
| — | Logica JS inline nell'HTML (doppia) | 27/69, **0 dopo settembre** | — | — | la regola di Layer A "tutto in artifacts.js" ha funzionato: una regola esplicita e coerente cambia il comportamento | snap:58b7562f, snap:31fa4c0d |
| — | **Non osservati** | banner cookie 0, analytics 0, tema scuro 0, JSON-LD 0, `og:` 0, mappe 1, grafici 1 | — | — | non vale la pena metterli nell'SDK v1 (§4.4) | — |

### 2.3 Quanto codice è "di piattaforma"

Attribuzione esclusiva delle righe JS per blocco (Appendice A, metodo 2), pipeline attuale:

| Famiglia | Righe JS | Nav | Form | Reveal | UI (modali, toast, tab, caroselli, varie) | Loop/input/fit/pausa | Audio | FX (particelle, shake) | Best/salvataggi | Logica specifica |
|---|---|---|---|---|---|---|---|---|---|---|
| Non-giochi (n=27; include widget canvas in siti e landing) | 7.476 | 12,3% | 11,0% | 6,2% | 10,5% | 8,8% | 1,9% | 2,1% | — | 47,1% |
| Giochi (n=17) | 20.173 | 0,8% | 0,3% | 2,0% | 14,8% | 8,6% | 5,6% | 9,5% | 1,0% | 57,3% |

Nei siti circa metà del JS è comportamento standard; nei giochi la parte standard non ancora
coperta dall'SDK è soprattutto audio, loop, schermate e salvataggi. Il resto è gameplay, e lì il
modello deve restare libero.

### 2.4 Perché succede: istruzioni attuali e costo

| Dove | Dimensione | Quando entra | Cosa dice sui pattern sopra |
|---|---|---|---|
| Layer A `buildBaseConstraintsLayer()` | 7.592 caratteri (~1,9k token), sempre | ogni generazione | "forms validate and handle submit" (`systemPromptLayers.ts:282`) → spinge al form finto; "Persist game state to memory only" (`:315`) e "Do not rely on localStorage" (`:320`); "Render visible on-screen controls" (`:319`) |
| Layer E `DEFAULT_PRE_PROMPT` | 12.206 caratteri (~3,0k token) | ogni generazione | catalogo CDN con AOS, Swiper, GLightbox, Alpine e le loro regole a coppie (`GetLlmPromptConfig.ts:55-160`, ~1,8 KB solo per AOS e coppie atomiche) |
| Layer V `buildServiceContractLayer()` | 2.014 caratteri (~500 token) | **solo** preset `form` o `serviceConfig.forms.enabled` (`systemPromptLayers.ts:237`, `ResolvePromptExecution.ts:404`) | slot + manifest, divieto di gestori; in produzione presente in 2 snapshot su 198 |
| Layer B landing/website | 1,4 KB | preset | "form" e "navigazione con anchor" come sezioni obbligatorie (`ProjectPreset.ts:429`), default `featureTags: ["feat:contact-form"]` |
| Layer B form | 1,3 KB | preset | "validazione client-side", "deve funzionare come prototipo senza backend" (`ProjectPreset.ts:494-496`) — contro Layer V |
| `ARCADE_PLAYABILITY_MODULE` | 6.893 caratteri (~1,7k token), di cui ARCADE SDK 2.329 (~580 token) | preset gioco | `configure`, `fit`, pausa, `submitScore`; "NEW BEST in localStorage" (`ProjectPreset.ts:317`); "fixed 1/60 s steps with an accumulator" (`:312`); ZzFX da CDN (`:320`) |
| Layer S, preset videogame | 6.932 caratteri (~1,7k token) | `LLM_TEMPLATE_SKILLS_ENABLED` | `game-input-and-loop.md:19` "do not rely on localStorage", `:23-24` "Provide on-screen controls" — contro l'SDK |
| Layer S, preset form | 4.833 caratteri | idem | `form-ux-validation.md:10-11` "work as a complete prototype without backend submission" — contro Layer V |
| Totale prompt di sistema | 40–57 KB (~10–14k token) | — | le parti SDK sono una frazione piccola: il problema è la coerenza, non la lunghezza |

---

## 3. Superficie proposta dell'SDK (`window.Andy`)

### 3.1 Principi

1. **Dichiarativo prima di tutto.** PLATFORM_CAPABILITY_RUNTIME.md ("LLM slot protocol"): *"Future
   capabilities should prefer declarative action markers plus typed manifest entries rather than
   imperative SDK calls generated by the model."* Un attributo costa 5–15 token e non può avere
   bug di logica; una chiamata imperativa sì. L'API JS esiste per i giochi (che sono codice) e per
   chi deve leggere dati in modo programmatico.
2. **Un global, un core, un registro.** `window.Andy` sostituisce `window.PageForgeRuntime` come
   superficie pubblica (Rule Zero: lo stesso cambio rinomina, non affianca). `window.AndyArcade`
   resta come **alias dello stesso oggetto** `Andy.arcade` per i giochi già generati: un'unica
   implementazione con due nomi, non due percorsi.
3. **Il modello dichiara, la piattaforma decide** (PROJECT_DATA_STORE §2.3). Nessun URL, nessuna
   policy, nessuna collezione inventata dal modello.
4. **Rifiuta, non sostituire; mai in silenzio.** Ogni operazione non disponibile restituisce un
   rifiuto tipizzato e visibile (§3.8); nessun fallback a localStorage, a dati finti o a un altro
   trasporto non dichiarato.
5. **Contenuto visibile senza JS.** I marker arricchiscono; non nascondono mai il contenuto
   di default (coerente con le "Visibility-without-JS rules" di Layer A).

### 3.2 Namespace

| Namespace | Copre | Forma | Fase |
|---|---|---|---|
| `Andy.site` | menu mobile, header sticky, pagine in un solo documento, nav attiva, titolo, pagine legali | marker + 4 metodi | P4 (= D3/F0) |
| `Andy.ui` | reveal, dialog, lightbox, tab, contatori, anno | solo marker | P4 |
| `Andy.forms` | form dichiarati (runtime esistente) | slot + manifest, 1 evento | P1 |
| `Andy.data` | lettura dei record pubblicati (`public_read`) | marker `data-andy-list` + 2 metodi | P5 (= D3) |
| `Andy.state` | stato per soggetto (`player_own`, poi `visitor_own`) | 2 metodi | P3 (= D2), D4 |
| `Andy.arcade` | SDK Arcade v2 + `loop`, `sfx`, `best`, `save`/`load` | metodi | P2–P3 |
| `Andy.version`, `Andy.capabilities`, `Andy.on` | introspezione ed eventi | proprietà | P2 |

### 3.3 `Andy.site`

**Marker (quello che scrive il modello):**

```html
<header data-andy-sticky> … <button data-andy-menu-toggle aria-controls="site-menu">Menu</button>
  <nav id="site-menu" data-andy-nav></nav> </header>

<section data-andy-page="home" data-andy-title="Studio Rossi">…</section>
<section data-andy-page="servizi" data-andy-title="Servizi">…</section>
<section data-andy-page="contatti" data-andy-title="Contatti">…</section>

<a href="#/servizi">Servizi</a>   <a href="#/privacy">Privacy</a>
```

Comportamento della piattaforma:

- `data-andy-menu-toggle`: apre/chiude l'elemento `aria-controls`, aggiorna `aria-expanded`,
  chiude su click di un link, su Escape e al cambio di pagina; blocca lo scroll del body mentre è
  aperto. (Risolve N1.)
- `data-andy-sticky`: imposta `data-andy-scrolled` sull'header oltre 8 px, con un solo listener
  passivo. Lo stile resta al modello (`header[data-andy-scrolled]{…}`). (N3.)
- `data-andy-page` (solo se ce n'è almeno uno): una pagina visibile alla volta; routing su hash
  `#/id` (funziona in `srcdoc`, sul percorso `/p/{id}/`, sul sottodominio e nello ZIP offline);
  aggiorna `document.title`, sposta il focus sul primo heading, imposta `aria-current` sui link
  della nav, gestisce avanti/indietro. Senza JS tutte le sezioni restano visibili una sotto
  l'altra. Ancora `#id` normali dentro una pagina continuano a funzionare.
- `data-andy-nav` vuoto: la piattaforma lo riempie con le pagine in ordine (`data-andy-title`);
  pieno: lo lascia com'è e gestisce solo lo stato attivo.
- Pagine legali di piattaforma: `#/privacy` e `#/cookies` vengono generate dal runtime a partire
  dall'informativa del progetto (`privacyNotice` di `ProjectFormSettings`, `packages/contracts/src/forms.ts:5-31`);
  se l'informativa manca, la pagina dice chiaramente "Informativa non ancora configurata dal
  titolare" — mai un testo legale inventato. (N4.)

**API JS:**

```ts
Andy.site.go(pageId: string): boolean            // false se la pagina non esiste (+ evento andy:refused)
Andy.site.current(): string | null               // id della pagina visibile, null se il sito non ha pagine
Andy.site.pages(): Array<{ id: string; title: string }>
Andy.site.on("page", (e: { id: string; from: string | null }) => void): () => void  // ritorna unsubscribe
```

**Limite noto:** con l'hash routing c'è un solo URL indicizzabile (analisi 2026-11-27 §5.2).
F2 (un file per pagina) resta la strada per la SEO e richiede la proposta AL-031/032.

### 3.4 `Andy.ui` (solo marker)

| Marker | Effetto | Sostituisce |
|---|---|---|
| `data-andy-reveal="fade-up\|fade\|zoom"` (+ `data-andy-delay="100"`) | entrata animata una volta, rispetta `prefers-reduced-motion`; lo stato di partenza è visibile (la classe che nasconde la aggiunge il runtime solo agli elementi sotto il fold, al boot) | AOS, IntersectionObserver custom (U1) |
| `<dialog id="x" data-andy-dialog>` + `<button data-andy-open="x">`, `data-andy-close` | `showModal()` nativo, Escape, click sul backdrop, ritorno del focus | modali custom (U2) |
| `data-andy-lightbox` su un contenitore di `<a href="grande.jpg"><img></a>` | lightbox accessibile con frecce/swipe; senza JS il link apre l'immagine | GLightbox, lightbox custom |
| `data-andy-tabs` con `[data-andy-tab=id]` e `[data-andy-panel=id]` | ruoli ARIA, frecce, primo tab attivo; senza JS i pannelli restano tutti visibili | tab/filtri custom (U4) |
| `data-andy-carousel` su una lista | scroll-snap CSS + frecce/punti; senza JS resta una lista scorrevole | Swiper, slider custom (U5) |
| `<span data-andy-count="1200">1200</span>` | conta da 0 quando entra in vista; il numero finale è già nel markup | contatori (U6) |
| `<span data-andy-year></span>` | anno corrente | `getFullYear()` (U6) |

FAQ: `<details>` nativo, nessun marker (già usato in 15/69). Toast: non serve un marker, perché
l'unico uso diffuso era il finto "inviato!" del form, che sparisce con P1.

### 3.5 `Andy.forms`

Resta il runtime esistente (`pf-forms-ui`, `pf-forms-mailto`, `pf-forms-capture`), con lo slot
`<div data-pf-form-id="contact"></div>` e il `serviceManifest` di Layer V. Cambiano tre cose:

1. **Layer V entra per tutti i preset web** che prevedono un form (website, landing, form), non
   solo quando il proprietario ha già attivato i form (`systemPromptLayers.ts:237`). La decisione
   "il modello dichiara un form" non dipende più da un'impostazione che il proprietario prende
   *dopo* la generazione.
2. **Un form dichiarato ma non attivato dal proprietario non finge.** Al publish lo slot viene
   compilato con i campi e un avviso visibile "Il modulo non è ancora attivo" (submit
   disabilitato), e il publish mostra un avviso al proprietario con il link all'impostazione.
   In anteprima il form funziona in modalità "anteprima: nessun invio" (come oggi per `capture`
   senza `publishId`).
3. **Evento pubblico unico:** `Andy.on("form:submitted", e => …)` con `{ formId, mode }`, mai i
   valori (gli eventi `pf-event-v1` esistenti, `browserRuntimeAssets.ts:21-26`, rinominati).

Attenzione: il punto 1 cambia una regola di PLATFORM_CAPABILITY_RUNTIME.md ("Layer V … non-empty
only when the selected preset or trusted project settings enable a supported capability"): è una
decisione del proprietario (domanda Q1).

### 3.6 `Andy.data` (D3) e `Andy.state` (D2/D4)

**Marker per le liste (il caso che copre quasi tutto D3):**

```html
<div data-andy-list="posts" data-andy-limit="6" data-andy-sort="-date">
  <template>
    <article><img data-andy-field="image"><h3 data-andy-field="title"></h3>
      <p data-andy-field="summary"></p><a data-andy-link>Leggi</a></article>
  </template>
  <p data-andy-empty>Nessun articolo per ora.</p>
</div>
```

- Il runtime clona il `<template>` per ogni record pubblicato; `data-andy-field` riempie
  `textContent` (mai `innerHTML`; il campo `richtext` arriva già sanitizzato dal server e va in
  un nodo dedicato), `src`/`alt` per `image`, `href` per `url`; `data-andy-link` porta al
  dettaglio `#/posts/{id}` se il sito ha pagine.
- `data-andy-sort` accetta solo un campo `indexed` (PROJECT_DATA_STORE §4.2); filtri solo
  `data-andy-where-<campo>="valore"` su campi indicizzati. Niente query libere (§11 dello stesso
  documento).
- Il modello vede in prompt **solo** le istanze che esistono nel progetto (blocco "PROJECT DATA",
  §5.3); un `data-andy-list` su un'istanza inesistente è una diagnostica di generazione, non una
  lista vuota.

**API JS:**

```ts
type AndyResult<T> = { ok: true; value: T } | { ok: false; code: AndyRefusalCode; message: string };

Andy.data.list(instance: string, opts?: { sort?: string; limit?: number /* ≤ 50 */;
               where?: Record<string, string | number | boolean>; cursor?: string })
  : Promise<AndyResult<{ items: Array<{ id: string; [field: string]: unknown }>; next: string | null }>>
Andy.data.get(instance: string, id: string): Promise<AndyResult<{ id: string; [field: string]: unknown }>>

Andy.state.get(key: string): Promise<AndyResult<{ value: unknown; revision: number } | null>>
Andy.state.set(key: string, value: unknown, opts?: { revision?: number })
  : Promise<AndyResult<{ revision: number }>>      // STATE_REVISION_STALE → code "ANDY_STALE"
```

`Andy.state` lavora sull'unica istanza `state` dichiarata dal progetto (il nome non lo sceglie
il modello); il soggetto lo risolve il server (PROJECT_DATA_STORE §3). Nessuna scrittura di
`records` dal sito prima di D5: in D3 i record li scrive solo il proprietario dal pannello dati.

### 3.7 `Andy.arcade` (= `AndyArcade`)

Restano invariati `configure`, `fit`, `on/off`, `submitScore`, `vibrate`, `menu`, `exit`,
`isTouch`, `inShell`, `version` (ARCADE_SDK.md §2). Si aggiungono:

```ts
Andy.arcade.loop(update: (dt: number /* = 1/60 */) => void, render: (alpha: number) => void): { stop(): void }
  // passo fisso 1/60 s con accumulatore, max 5 passi di recupero, si ferma su pause/visibilitychange

Andy.arcade.sfx(name: "jump" | "coin" | "hit" | "explode" | "power" | "select" | "lose" | "win",
                opts?: { pitch?: number /* 0.5–2 */; volume?: number /* 0–1 */ }): void
  // sintesi WebAudio di piattaforma, sbloccata dal primo input (già gestito dalla v2); nessun file, nessun CDN

Andy.arcade.best(score: number): Promise<AndyResult<{ best: number; isNew: boolean; source: "player" | "device" }>>
  // shell: miglior punteggio del giocatore dalla leaderboard; sito/ZIP: dispositivo (vedi Q5)

Andy.arcade.save(slot: string, data: unknown): Promise<AndyResult<{ revision: number }>>   // D2, player_own
Andy.arcade.load(slot: string): Promise<AndyResult<{ value: unknown; revision: number } | null>>
```

`save`/`load` sono `Andy.state` con istanza e chiavi fissate dalla piattaforma (slot ≤ 20 per
giocatore, valore ≤ 64 KB, PROJECT_DATA_STORE §4.5). Nella shell passano per `postMessage` →
shell → API col JWT del giocatore, come `submitScore`; i nuovi tipi di messaggio si aggiungono a
`parseArcadeGameMessage()` (`packages/contracts/src/arcade.ts:71-107`) con richiesta/risposta
correlate da un id.

### 3.8 Errori e rifiuti

- Le operazioni asincrone **non lanciano** per i casi previsti: risolvono `{ ok: false, code, message }`.
  Lanciano solo per errori di programmazione (argomento di tipo sbagliato: `TypeError` con
  messaggio esplicito).
- Codici chiusi:

| Codice | Quando |
|---|---|
| `ANDY_UNAVAILABLE` | la capability non è nel `runtimePlan` di questo artifact, o richiede D4/D5 (es. `save` su un sito pubblicato prima delle origini per sito) |
| `ANDY_OFFLINE` | nessun backend in questo contesto (ZIP, anteprima senza bridge) |
| `ANDY_FORBIDDEN` | la policy di accesso nega l'operazione |
| `ANDY_QUOTA` | `PROJECT_DATA_QUOTA_EXCEEDED` |
| `ANDY_STALE` | `STATE_REVISION_STALE` |
| `ANDY_INVALID` | valore fuori schema (dimensione, tipo, slot) |
| `ANDY_NOT_FOUND` | istanza, record o pagina inesistente |

- **Mai in silenzio:** ogni rifiuto emette `andy:refused` su `document` (`{ capability, op, code }`),
  un `console.warn` per codice e operazione, e in anteprima arriva al workspace via `postMessage`,
  dove l'ispettore lo mostra. I componenti dichiarativi non disponibili mostrano un avviso
  visibile nel loro contenitore (come fa già `forms-ui`: "Il servizio del modulo non è
  disponibile", `browserRuntimeAssets.ts:45-52`).
- **Marker sconosciuti:** `data-andy-*` fuori registro, o con un valore non ammesso, producono una
  diagnostica al commit della versione (§4.2). Il runtime non li indovina.

### 3.9 Versioni, distribuzione, CSP

- **Un solo script per artifact.** Il registro concatena, in ordine di dipendenza, i moduli
  richiesti dal `runtimePlan` in `pf-runtime.<hash12>.js` (più `pf-runtime.<hash12>.css` per
  `Andy.ui`/`Andy.site`), con `runtimePlan.assets` che conserva sha256 e versione di ogni modulo.
  È copiato nella cartella del sito e nello ZIP (regola esistente: "copied locally into published
  and ZIP artifacts", PLATFORM_CAPABILITY_RUNTIME.md "Runtime packaging"); col nome che contiene
  l'hash si può servire con `Cache-Control: public, max-age=31536000, immutable`.
- **Versioni:** `Andy.version = "1.<minor>"`; i moduli tengono il major nel nome (`site.v1`,
  `arcade.v2`). Un publish o un republish risolve l'ultima minor dello stesso major; un deployment
  esistente non cambia mai da solo (oggi pub:f60e7b1a mostra il costo di questa scelta: il gioco
  pubblicato non ha l'SDK finché non viene ripubblicato, domanda Q4). Un cambio di major richiede
  una rigenerazione, perché cambia il contratto col modello.
- **CSP:** niente `eval`, `new Function`, handler inline o attributi `style` scritti con
  `setAttribute`; configurazione in `<script type="application/json" id="andy-config">` (dati,
  non codice) oppure nel file di config esistente. Deve girare con `script-src 'self'` più la
  lista CDN approvata. Il `<script>` dell'SDK va prima di `script.js`, così `window.Andy` esiste
  quando parte il codice generato.
- **Budget di peso (gzip):** core ≤ 3 KB, site ≤ 5 KB, ui ≤ 6 KB, data ≤ 3 KB, arcade ≤ 9 KB (oggi
  15,7 KB non compressi inline, `arcade.ts:149-439`), sfx ≤ 3 KB. Un test lo verifica.

### 3.10 Comportamento per contesto

| Capability | Anteprima workspace (`srcdoc`, `allow-scripts`) | Shell Arcade (iframe opaco) | Sito pubblicato, percorso (beta) | Sito pubblicato, sottodominio | ZIP esportato (offline) |
|---|---|---|---|---|---|
| `Andy.site`, `Andy.ui` | completo | — | completo | completo | completo |
| `Andy.forms` mailto | apre il client di posta | — | sì | sì | sì |
| `Andy.forms` capture | "anteprima: nessun invio" | — | invio same-origin | invio same-origin | avviso "modulo attivo solo sul sito pubblicato" |
| `Andy.data.list/get` | bridge verso il workspace col JWT del proprietario: pubblicati + bozze marcate `draft` | — | `GET /p/{id}/_pf/data/…` (solo `published`, campi `public`) | idem sul proprio host | **copia congelata** dei record pubblicati in `data/records-*.json` all'export, con data dell'export; oppure rifiuto `ANDY_OFFLINE` (Q7) |
| `Andy.state` / `arcade.save/load` | bridge → stato del proprietario come giocatore | `player_own` via shell | `ANDY_UNAVAILABLE` fino a D4 | `visitor_own` da D4 | `ANDY_OFFLINE` |
| `arcade.submitScore` | ignorato (come oggi) | leaderboard | `ANDY_UNAVAILABLE` (leaderboard pubblica: decisione separata, analisi 2026-11-27 §1.4) | idem | `ANDY_OFFLINE` |
| `arcade.configure/fit/loop/sfx` | completo | completo | completo | completo | **completo** (oggi lo ZIP non include l'SDK: ARCADE_SDK.md §1) |

Lo ZIP funziona offline per tutto ciò che non ha bisogno del server e lo dice per il resto: il
README dello ZIP elenca le capability rifiutate offline.

---

## 4. Il servizio architetturale lato server

### 4.1 Componenti

| Componente | Livello | Responsabilità | Parte da |
|---|---|---|---|
| `AndyMarkerRegistry` | `packages/contracts` | elenco chiuso di marker (`data-andy-*`), valori ammessi, capability e modulo che li servono; **genera anche il testo del blocco prompt** (§5), così prompt, validatore e runtime non possono divergere | nuovo |
| `PlatformCapability` | domain | descrittore: `id`, `version`, `modules`, schema di marker e manifest, trasporti ammessi (`shell`, `site`, `none`), policy, `ProjectDataCapability` | analisi 2026-11-27 §1.4 |
| `ResolveRuntimePlan` | application, puro | (preset, `serviceManifest`, marker trovati, impostazioni del progetto, contesto di consegna) → `runtimePlan` + diagnostiche. Unico punto: lo chiama `prepareArtifactServices()` (`prepareArtifactServices.ts:10-27`), già condiviso da anteprima, commit, publish e ZIP | estende l'esistente |
| `MarkerScanner` | application | parse dell'HTML con cheerio (già dipendenza, `apps/api/package.json:31`), non ricerca di sottostringhe | sostituisce `usesArcadeSdk()` (`arcade.ts:445-447`) |
| `PlatformRuntimeRegistry` | application | moduli versionati con hash, bundle per piano (§3.9) | `PlatformRuntimeRegistry.ts` |
| `PublicCapabilityGateway` | presentation + application | `/p/:publishId/_pf/:capability/:instanceId/:action` (e host del sottodominio), pipeline unica: rate limit → content type → host → Origin → body → deployment live → policy → validazione → quota → operazione | analisi 2026-11-27 §1.4; i form migrano lì |
| `CapabilityBridge` | web (workspace, shell Arcade) | messaggi `andy:request`/`andy:response` validati da un parser in contracts, chiamate API col JWT + `x-project-id` | generalizza il canale Arcade |
| `ProjectDataRegistry` | composition | pannello dati, export, cancellazione per `records` e `state` | `composeProjectData.ts` |

### 4.2 Contratti

- **Marker → capability:** se l'HTML contiene un marker, il piano contiene il modulo; se il
  marker non è nel registro, la diagnostica `ANDY_MARKER_UNKNOWN` viene salvata con la versione e
  mostrata nel workspace (il generated-JS gate di PLATFORM_CAPABILITY_RUNTIME.md ha la stessa
  forma). I preset gioco portano sempre `arcade`, senza guardare il codice.
- **`runtimePlan` persistito nello snapshot.** Oggi il piano viene ricalcolato a ogni consegna;
  salvarlo insieme alla versione rende tracciabile "con quale runtime girava questa versione".
  Tocca il ciclo di vita dell'artifact: **serve una proposta AL-032** (AL-031,
  `ARTIFACT_LIFECYCLE_SPEC.md:214-222`). Lo stesso vale per il bundle unico nel publish e nello
  ZIP e per l'inclusione dell'Arcade nello ZIP.
- **Trasporto deciso dalla piattaforma:** `shell` (anteprima e Arcade), `site` (sito
  pubblicato), `none` (ZIP). Il codice generato non vede mai URL, token o id di progetto.
- **Policy:** quelle chiuse di PROJECT_DATA_STORE §5. Lettura pubblica = solo `published` e
  campi `public`; `player_own` dal JWT del giocatore; `visitor_own` solo con origine per sito
  (D4); scope `{ ownerUserId, projectId, instanceId }` sempre dal deployment o dal JWT, mai dal
  body.

### 4.3 Mappatura sulle capability dati

| Superficie SDK | Capability | Policy | Pannello dati |
|---|---|---|---|
| `Andy.forms` | `forms` (`form_submissions`) | append anonimo (esistente) | esistente |
| `Andy.arcade.submitScore` / `best` (shell) | `leaderboard` (`leaderboard_scores`) | esistente | esistente |
| `Andy.arcade.save/load`, `Andy.state` | `state` (`project_state`) | `player_own` (D2), `visitor_own` (D4) | D2 |
| `Andy.data`, `data-andy-list` | `records` (`project_records`) | `public_read` (D3), poi `member_*` (D5) | D3 |
| `Andy.site`, `Andy.ui` | nessuna (solo client) | — | — |

### 4.4 Fuori scope

- Query libere, aggregazioni, join o filtri scritti dal modello (PROJECT_DATA_STORE §11).
- Codice server generato dal modello; proxy verso API di terzi.
- Analytics e tracciamento, banner cookie: non usati da nessun artifact e non necessari finché
  i siti non impostano cookie; se arriveranno, saranno di piattaforma (configurati dal
  proprietario), non dichiarati dal modello.
- Tema scuro, i18n a runtime (I18N_ARTIFACTS_SPEC.md è il suo posto), icone (Lucide resta CDN),
  grafici (Chart.js resta CDN), mappe.
- Animazioni creative (GSAP), particelle e "game feel": sono il prodotto del modello.
- Scrittura di `records` dal sito prima dei membri (D5); pagamenti; email diverse dalle
  notifiche dei form (C2).

---

## 5. Impatto su prompt e template

### 5.1 Blocco per i preset web (website, landing; anche neutral se ci sono sezioni)

Sostituisce Layer V attuale come "LAYER V — PLATFORM SDK" (la parte FORM OWNERSHIP resta, accorciata).
**1.427 caratteri, ~360 token.** Generato da `AndyMarkerRegistry`.

```text
## LAYER V — PLATFORM SDK (window.Andy, loaded by the platform; never define or load it)
Use these markers instead of writing the behaviour yourself. Markup must read well with JS off.
- Mobile menu: <button data-andy-menu-toggle aria-controls='site-menu'> and <nav id='site-menu'>. The SDK opens/closes it, sets aria-expanded, closes on link click and Escape. In-page links are plain href='#id'; smooth scroll is CSS scroll-behavior. Do not write menu or scroll JS.
- Header shadow on scroll: <header data-andy-sticky>; style header[data-andy-scrolled].
- Reveal on scroll: data-andy-reveal='fade-up|fade|zoom' (content stays visible without JS). Do not use AOS or IntersectionObserver for this.
- Dialogs: <dialog id='x' data-andy-dialog> opened by <button data-andy-open='x'>. Gallery: data-andy-lightbox on a container of <a href='full.jpg'><img></a>. Tabs: data-andy-tabs on a container of [data-andy-tab='id'] buttons and [data-andy-panel='id'] panels. FAQ: native <details>.
- Counters: <span data-andy-count='1200'>1200</span>. Current year: <span data-andy-year></span>.
- Forms: see FORM OWNERSHIP; never write submit handlers, validation or a fake success message.
- Links to pages that do not exist in this artifact: Privacy and Cookie policy use href='#/privacy' and href='#/cookies' (platform pages); never href='#'.
- artifacts.js is only for behaviour no marker covers. A marker you do not use costs nothing.
```

Più FORM OWNERSHIP di Layer V attuale (~2.000 caratteri, ~500 token; può scendere a ~1.200
togliendo le ripetizioni sui divieti, che il blocco sopra già esprime).

### 5.2 Aggiunta per siti multipagina e dati (D3)

**750 caratteri, ~190 token**, più l'elenco delle istanze reali del progetto (≈ 15 token per
istanza: id, campi pubblici, campi ordinabili).

```text
SITE PAGES (Andy.site): one document, several pages.
- Each page is <section data-andy-page='id' data-andy-title='Title'>; the first is home. Link with href='#/id'. The SDK shows one page at a time, updates the title, focus and active link (aria-current), and handles back/forward. <nav data-andy-nav> may stay empty: the SDK fills it from the pages in order.
- Lists fed by the project's data: <div data-andy-list='posts' data-andy-limit='6' data-andy-sort='-date'><template><article><h3 data-andy-field='title'></h3><p data-andy-field='summary'></p><img data-andy-field='image'></article></template><p data-andy-empty>No posts yet.</p></div>. Only collections listed in PROJECT DATA below exist; never invent one, never hardcode the records in JS.
PROJECT DATA: posts(title, summary, image, date; sort: date) · events(title, date, place; sort: date)
```

### 5.3 Blocco Arcade (sostituisce la sezione ARCADE SDK di `ARCADE_PLAYABILITY_MODULE`)

**1.539 caratteri, ~390 token**, contro 2.329 caratteri (~580 token) della sezione attuale più
~900 caratteri sparsi in GAME FEEL, SCORE e LIBRARIES AND AUDIO che diventano superflui.

```text
ARCADE SDK (window.AndyArcade, alias of Andy.arcade, loaded by the platform; never define it). Guard every call: if (window.AndyArcade) {...}; without it the game must still play with the keyboard.
- AndyArcade.configure({ touch, buttons, orientation }) once at startup. touch: "dpad" (platform, maze, grid), "joystick" (top-down, shooter, racer), "swipe" (lanes, runner, snake, falling blocks), "tap" (one button), "pointer" (aiming/dragging; read pointer events and keep a keyboard path), "none". buttons ⊆ ["a","b","x","y"] = Space, Shift, K, P. orientation "landscape"|"portrait"|"any". Never write touch controls, on-screen buttons or gesture code. With dpad/joystick keep the HUD at the top.
- AndyArcade.fit(canvas, w, h): fixed internal resolution, letterboxed.
- AndyArcade.loop(update, render): fixed 1/60 s update steps, render once per frame, stops while paused. Do not write your own accumulator.
- AndyArcade.on("pause"|"resume", fn). AndyArcade.vibrate(ms).
- AndyArcade.sfx("jump"|"coin"|"hit"|"explode"|"power"|"select"|"lose", { pitch }) for sound; no audio files, no audio libraries, no AudioContext code.
- Game over: AndyArcade.submitScore(n) exactly once (integer ≥ 0); r = AndyArcade.best(n) returns { best, isNew } for the "NEW BEST" label. Never use localStorage.
- Saves (only if the game has progress worth keeping): await AndyArcade.save("slot-1", data) and await AndyArcade.load("slot-1") → { ok, value } ; a result with ok:false means "not available here": keep playing without it and say so on screen.
```

Nota sul guard: con l'SDK sempre incluso per i preset gioco (anche nello ZIP), `if (window.AndyArcade)`
serve solo per le copie fuori piattaforma. Si può togliere in una versione successiva se lo ZIP
lo include sempre (risparmio ~30 token e un ramo di codice in ogni gioco).

### 5.4 Forms (preset form)

Layer V attuale resta (è già dichiarativo). Va tolto il testo che lo contraddice (§5.5).

### 5.5 Istruzioni che il blocco sostituisce o che vanno tolte

| Fonte | Testo | Azione |
|---|---|---|
| `systemPromptLayers.ts:282` | "forms validate and handle submit, navigation links resolve…" | riscrivere: "forms are declared (Layer V); navigation uses the platform markers" |
| `systemPromptLayers.ts:315`, `:320` | stato solo in memoria, niente localStorage | togliere per i giochi (lo stato passa dall'SDK); tenere "never use localStorage" |
| `systemPromptLayers.ts:319` | "Render visible on-screen controls" | togliere per i preset gioco (l'SDK li disegna) |
| `systemPromptLayers.ts:308-314` | regole AOS/Alpine/visibilità (1,7 KB) | ridurre a 2 righe quando `data-andy-reveal` sostituisce AOS |
| `GetLlmPromptConfig.ts:84-101`, `:140-153` | AOS, Swiper, GLightbox e le loro coppie atomiche (~1,8 KB) | togliere dal catalogo quando `Andy.ui` li sostituisce (Rule Zero: un solo modo per fare un reveal; Q2) |
| `ProjectPreset.ts:312`, `:317`, `:320` | accumulatore, NEW BEST in localStorage, ZzFX da CDN | sostituiti da `loop`, `best`, `sfx` |
| `ProjectPreset.ts:494-496` | "validazione client-side", "prototipo senza backend" (preset form) | togliere: contraddice Layer V |
| `ProjectPreset.ts:981` | "stato locale alla pagina; nessun backend" | riscrivere: "salvataggi solo con AndyArcade.save" |
| `game-input-and-loop.md:19`, `:23-24` | memoria soltanto; "Provide on-screen controls" | allineare all'SDK (vale per tutti i preset gioco che caricano la skill) |
| `form-ux-validation.md:10-11` | "prototype without backend submission" | allineare a Layer V |
| `ProjectPreset.ts:429`, skill `website-information-architecture` | "navigazione con anchor" | aggiungere "pagine legali `#/privacy`" |

### 5.6 Bilancio dei token

| Preset | Input aggiunto | Input tolto | Output risparmiato (stima) |
|---|---|---|---|
| website/landing | +360 (blocco web) + ~500 (FORM OWNERSHIP, oggi assente) | −470 (AOS/Swiper/GLightbox) −150 (Layer A) | −1.200…−1.600 per un sito con form: ~80 righe JS (≈3 KB) + markup del form (≈1,8 KB) → marker e manifest (≈0,5 KB) |
| website multipagina (D3) | +190 + ~15 per istanza | — | le liste di contenuto non vengono più scritte due volte (HTML + array JS) |
| videogame/freerunner | +390 | −580 (sezione attuale) −230 (righe superflue) −~400 (righe in conflitto di Layer A e della skill) | −~2.000: audio (~130 righe in 9/17), loop (~47 in 17/17), best/salvataggio (~32 in 6/17) |

Le stime di output vengono da §2.3 con ~38 byte per riga e ~3 byte per token (rapporto misurato
sui siti: 2,98 byte di artifact per token di output). Sono ordini di grandezza da verificare
con P0–P2 (§6, gate "corpus").

---

## 6. Piano a fasi

| Fase | Contenuto | Dimensione | Gate (verificati, non dichiarati) |
|---|---|---|---|
| **P0** Igiene del prompt | togliere le contraddizioni di §5.5 che non dipendono dall'SDK nuovo (localStorage, controlli a schermo, "senza backend", "handle submit") | ½ giorno, nessun cambio runtime | test di composizione del prompt (`systemPromptComposer.ssot.test.ts`): nessun layer contiene insieme "never write touch controls" e "Provide on-screen controls"; reseed dei preset |
| **P1** Form sempre dichiarati (primo slice SDK) | Layer V per website/landing/form; slot compilato con avviso "non ancora attivo" se il proprietario non ha attivato i form; avviso al publish | 2–3 giorni | fixture di generazione con slot + manifest; publish senza `serviceConfig` → markup con submit disabilitato e avviso; publish con capture → `form_submissions` riceve un invio (test d'integrazione esistenti in `FormCaptureRuntime.test.ts`); scanner di corpus: 0 gestori di submit finti nelle nuove generazioni |
| **P2** Core `window.Andy` + Arcade nel registro | `pf-runtime-core` espone `Andy`; Arcade come modulo del registro attivato dal preset (via `usesArcadeSdk` e l'iniezione inline, **nello stesso cambio**); `AndyArcade` alias; `loop`, `sfx`, `best`; Arcade nello ZIP | 1 settimana + proposta AL-032 (bundle, piano nello snapshot, ZIP) | parità del piano tra anteprima, publish e ZIP; test di contratto dei messaggi; budget di peso; pagina pubblicata con CSP `script-src 'self'` funzionante (puppeteer); `arcadeStickDirections`/`classifyArcadeGesture` restano allineati |
| **P3 = D2** Salvataggi | `state` + `player_own`; `Andy.arcade.save/load` via shell; pannello dati | come PROJECT_DATA_STORE D2 | accettazione D2 ("un gioco salva e ripristina uno slot; due utenti non vedono mai lo stato l'uno dell'altro"); suite di isolamento |
| **P4** `Andy.site` + `Andy.ui` (D3/F0) | marker di navigazione, pagine in un documento, pagine legali, reveal/dialog/lightbox/tab/carosello/contatori; fuori AOS/Swiper/GLightbox dal catalogo | 1–1,5 settimane | test DOM (jsdom o puppeteer) per ogni marker, con JS spento = contenuto visibile; registro marker ↔ blocco prompt ↔ runtime allineati da un test; corpus: `href="#"` verso 0, menu con `aria-expanded` 100% |
| **P5 = D3** Dati | `records` `public_read`; `Andy.data` + `data-andy-list`; rotta di lettura sul gateway; copia congelata nello ZIP | come D3 | accettazione D3 ("le bozze non tornano mai"); regola nginx per la nuova rotta sul sottodominio (oggi l'allow-list ammette solo il submit dei form, `the stack nginx allow-list of the site subdomains`) |
| P6 = D4/D5 | `visitor_own`, membri | — | come PROJECT_DATA_STORE |

**Scanner di corpus come gate permanente.** Le euristiche di questa analisi (Appendice A)
diventano uno script read-only (`scripts/artifact-corpus-report.ts`) che gira su un insieme di
generazioni di riferimento e sul database di un ambiente: form finti, `href="#"`, controlli
touch custom, localStorage, marker sconosciuti. È la misura che dice se il modello usa l'SDK.

### Rischi

| Rischio | Effetto | Mitigazione |
|---|---|---|
| Il modello ignora i marker e riscrive il comportamento | doppio comportamento (es. due toggle del menu) | diagnostica al commit quando un marker e un gestore equivalente coesistono; misura col corpus; il blocco prompt dice cosa **non** scrivere |
| Raggio d'azione: un bug dell'SDK rompe tutti i siti | regressione diffusa | file versionati copiati per deployment (i siti pubblicati non cambiano finché non si ripubblica); test DOM per marker; budget e CSP nei gate |
| Omologazione visiva | siti simili | l'SDK dà solo comportamento; lo stile resta CSS del modello (`[data-andy-scrolled]`, classi di stato documentate) |
| Hash routing e SEO | una sola URL indicizzabile | dichiarato come limite di F0; F2 con proposta AL-031 |
| Anteprima senza rete | dati non visibili in anteprima | bridge verso il workspace col JWT del proprietario |
| Origine condivisa nel percorso beta | stato del visitatore leggibile da altri siti | `visitor_own` rifiutato in beta (PROJECT_DATA_STORE §10.1), solo sottodominio |
| SDK pubblicato "congelato" (caso pub:f60e7b1a) | funzioni nuove assenti nei vecchi siti | avviso nel pannello di publish quando il runtime del deployment è più vecchio della minor corrente (Q4) |

### Domande per il proprietario

- **Q1.** Layer V sempre attivo per website/landing/form, con il form che dice "non ancora
  attivo" finché non viene configurato? (Cambia una regola di PLATFORM_CAPABILITY_RUNTIME.md.)
- **Q2.** `Andy.ui` sostituisce AOS, Swiper e GLightbox nel catalogo CDN (Rule Zero: un solo modo
  per lo stesso comportamento) o li affianca? La raccomandazione è sostituire.
- **Q3.** D3/F0 con hash routing `#/pagina` (funziona ovunque, anche nello ZIP) accettando il
  limite SEO fino a F2?
- **Q4.** Republish: aggiornare automaticamente alla minor corrente (consigliato) e avvisare dei
  deployment con runtime vecchio?
- **Q5.** `Andy.arcade.best()` fuori dalla shell: "miglior punteggio di questo dispositivo" (con
  `source: "device"` esplicito) o rifiuto `ANDY_UNAVAILABLE`? Il primo è una seconda fonte di
  verità, ma dichiarata nel risultato.
- **Q6.** `Andy.arcade.sfx`: una tavolozza di suoni di piattaforma va bene, sapendo che i giochi
  suoneranno più simili tra loro?
- **Q7.** ZIP con contenuti da DB: copia congelata dei record pubblicati (consigliato) o rifiuto?
- **Q8.** Pagine legali generate dal runtime a partire dall'informativa del progetto: chi la
  scrive e dove (oggi esiste solo per i form)?
- **Q9.** Bundle unico per artifact (`pf-runtime.<hash>.js`) al posto dei file per modulo:
  conferma, visto che cambia l'output di publish e ZIP (proposta AL-032)?

---

## Appendice A — Metodo e query

### A.1 Fonti

- **Server beta**, solo letture eseguite nel container API (`MongoClient.connect(process.env.MONGODB_URI)`;
  nessuna variabile d'ambiente stampata). Gli script (non versionati) erano:
  - `q1_shapes.js` — chiavi (non valori) di `preview_snapshots`, `projects`, `site_deployments`,
    `publish_history`, `leaderboard_scores`;
  - `q2_stats.js` — conteggi per preset, stato dei deployment, dimensioni aggregate;
  - `q3_export.js` — html/css/js degli snapshot con metadati non personali (modello, token,
    preset, publishId, dimensioni dei layer del prompt); esclusi messaggio utente e pre-prompt;
  - `q4_lb.js` — conteggio `leaderboard_scores` per progetto/board (senza nomi), progetti con
    `serviceConfig`, conteggio `form_submissions`;
  - `q5_layers.js` — dimensione di ogni layer (marker `PF_LAYER`) dei prompt di novembre, senza testo;
  - `q6_dep.js` — data di deploy di pub:f60e7b1a.
- **Siti pubblici:** `/p/{f60e7b1a,8bf1e6ad,6ae309a1}/` e `script.js` di f60e7b1a sull'origine dei siti
  pubblicati, trattati come dati e mai eseguiti.
- **Locale:** stack di sviluppo non avviato (`docker ps`: nessun container del progetto);
  `data/workspaces` contiene solo manifest di test.
- Un secondo ambiente di prova non esiste più: il campione è tutto quello che c'è.

### A.2 Rilevazione

1. **Frequenza** (`tools/patterns.py`): regex sul sorgente HTML+JS di ogni artifact, un pattern
   alla volta; un artifact conta una volta per pattern.
2. **Dimensione** (`tools/attrib.py`): il JS viene spezzato in blocchi (istruzioni di livello
   superiore, scendendo di livello finché il blocco supera 40 righe; gestisce stringhe, template
   e commenti, non le regex letterali); ogni blocco va a una sola categoria, quella con più
   corrispondenze di parole chiave, altrimenti "logica specifica". Sottostima le categorie quando
   gli helper hanno nomi generici (es. `setError` finisce in "logica specifica").
3. **Form** (`tools/forms_nav.py`): per artifact con `<form>`: gestore di submit presente,
   chiamate di rete (`fetch`, XHR, `sendBeacon`), `mailto:`, `action`, `setTimeout` dopo il submit.
4. **Giochi:** matrice per artifact (SDK, touch, tastiera, loop, audio, best, pausa) e lettura
   manuale di pub:f60e7b1a, pub:8bf1e6ad, pub:326d8bc9, pub:64be1028.
5. **Lettura manuale** di 12 artifact per controllare le euristiche: i falsi positivi noti sono
   "cookie" (la parola compare nei testi privacy: 5 rilevazioni, 0 banner veri) e "mailto" (link
   di contatto, non invio di form); entrambi sono stati esclusi dalle conclusioni.

### A.3 Limiti

- 69 progetti, in maggioranza dell'owner e generati prima di settembre; i giochi con l'SDK v2 non
  esistono ancora in produzione (v2 dal 28-11). Le percentuali sui giochi "recenti" valgono per
  17 artifact di 4 progetti.
- La scomposizione in blocchi è approssimata; le dimensioni sono ordini di grandezza.
- Token stimati come caratteri/4 per il testo del prompt e byte/3 per il codice generato.

## Appendice B — Artifact attivi esaminati (n=69)

`patterns detected`: menu = toggle mobile, scrollJS = smooth scroll in JS, hdr = header allo
scroll, reveal, form = gestore di submit, wizard, modal, toast, tabs, slides, raf, keys, touch,
audio, fit, fx, count, parallax, countdown, i18n, AndyArcade, submitScore.

| # | snapshot | publishId | preset | created | model | JS lines | HTML KB | patterns detected |
|---|---|---|---|---|---|---|---|---|
| 1 | 084cbc40 | — | (none) | 2026-04-10 | qwen3-vl-8b-instruct | 1 | 7.5 | — |
| 2 | 09b8d83a | e19f3ba8 | (none) | 2026-04-23 | DeepSeek-V3.2 | 189 | 26.9 | — |
| 3 | 09d8f897 | — | (none) | 2026-06-02 | DeepSeek-V4-Pro | 7 | 6.6 | form |
| 4 | 22567a7b | — | (none) | 2026-05-15 | MiniMax-M2.5 | 41 | 10.0 | — |
| 5 | 65f07cdc | 86c8c83f | (none) | 2026-05-15 | gemma-4-31B-it | 35 | 20.6 | scrollJS, reveal |
| 6 | 7b1bc32e | — | (none) | 2026-04-29 | — | 55 | 40.4 | scrollJS, reveal |
| 7 | 8557939f | — | (none) | 2026-05-05 | MiniMax-M2.5 | 13 | 21.5 | — |
| 8 | a32bfda5 | 01e832a9 | (none) | 2026-04-28 | — | 29 | 36.6 | scrollJS, reveal, wizard |
| 9 | a67a2379 | — | (none) | 2026-06-01 | MiniMax-M3 | 1 | 3.4 | — |
| 10 | bc2e4121 | 3a62c508 | (none) | 2026-04-09 | gemma-4-26b-a4b-it | 285 | 1.8 | raf, keys, touch, fx, fit |
| 11 | bf3d3cc2 | — | (none) | 2026-04-10 | minimax-m2.7 | 2 | 25.9 | keys, fx |
| 12 | bfab9ad7 | — | (none) | 2026-04-10 | claude-3-haiku | 1 | 0.2 | — |
| 13 | dcb24f88 | — | (none) | 2026-08-17 | Kimi-K3 | 167 | 18.6 | menu, reveal, form, wizard, raf |
| 14 | fe2f3f88 | ea5143af | (none) | 2026-04-23 | Kimi-K2.6 | 8 | 9.2 | hdr, reveal, form |
| 15 | 228b7915 | 5aa3cc08 | a4poster | 2026-04-22 | gemma-4-31b-it | 0 | 7.4 | — |
| 16 | 7d9e8850 | — | a4poster | 2026-04-23 | gemma-4-31b-it | 0 | 9.2 | — |
| 17 | 7e112c71 | — | a4poster | 2026-05-08 | gemma-4-26b-a4b-it | 1 | 8.0 | — |
| 18 | 47d286f4 | 6d81b896 | form | 2026-11-23 | gemini-3.8-flash | 62 | 6.8 | toast |
| 19 | 0c337452 | e041821c | freerunner | 2026-04-28 | DeepSeek-V4-Pro | 1 | 8.7 | raf, touch, fit |
| 20 | 0dd52514 | 0a90a531 | freerunner | 2026-10-01 | gemini-3.8-flash | 772 | 12.6 | form, modal, countdown, raf, keys, touch, fx, fit |
| 21 | 261f4852 | 9327d670 | infographic | 2026-04-28 | — | 73 | 1016.9 | wizard, i18n |
| 22 | c1432152 | 761b5aa5 | infographic | 2026-09-30 | MiniMax-M3 | 168 | 31.4 | scrollJS, reveal, form |
| 23 | 5a33772b | d930eef0 | interactive-story | 2026-04-28 | GLM-5.1 | 179 | 32.4 | scrollJS, fx |
| 24 | 05413c2c | — | landing | 2026-11-30 | MiniMax-M3 | 218 | 24.9 | reveal, form, wizard, raf, keys |
| 25 | 09c7b721 | f28c48f2 | landing | 2026-06-25 | gemma-4-31b-it | 246 | 3.8 | count, modal, raf, keys |
| 26 | 19a1e287 | 70a8faf5 | landing | 2026-05-29 | — | 34 | 74.7 | scrollJS, hdr |
| 27 | 1c151665 | 90018c91 | landing | 2026-09-30 | gemini-3.8-flash | 152 | 50.5 | scrollJS, form |
| 28 | 2433a8e4 | 45641170 | landing | 2026-04-28 | MiniMax-M2.5 | 7 | 20.2 | menu |
| 29 | 2a0fb494 | b5d917da | landing | 2026-04-10 | — | 11 | 52.1 | — |
| 30 | 4909bdbd | 24e49ba1 | landing | 2026-05-06 | gemma-4-31B-it | 27 | 15.4 | form |
| 31 | 5be20e3b | — | landing | 2026-05-15 | MiniMax-M2.5 | 107 | 23.4 | hdr, form |
| 32 | 65b33c1a | 312a6785 | landing | 2026-10-01 | gemini-3.8-flash | 112 | 44.7 | scrollJS, form, modal |
| 33 | a399a9e6 | e6bfcf4a | landing | 2026-07-08 | — | 161 | 21.6 | scrollJS, hdr, parallax |
| 34 | c3762591 | a7eeb8d8 | landing | 2026-04-10 | gemma-4-31b-it | 31 | 13.5 | — |
| 35 | e026e8e4 | — | landing | 2026-05-15 | MiniMax-M2.5 | 1 | 2.4 | — |
| 36 | f028802f | b6eb36d8 | landing | 2026-11-24 | gemini-3.8-flash | 165 | 57.6 | scrollJS, form, modal |
| 37 | f55b97fa | e8b3c9d0 | landing | 2026-09-11 | — | 149 | 56.0 | scrollJS, form, modal |
| 38 | 08b357b3 | — | neutral | 2026-07-07 | GLM-5.1 | 187 | 9.3 | form, raf, fx, fit |
| 39 | c8464158 | — | neutral | 2026-10-01 | kimi-k3 | 31 | 11.5 | menu, countdown |
| 40 | 25c01526 | — | slideshow | 2026-05-20 | MiniMax-M2.5 | 63 | 14.5 | slides, keys |
| 41 | 31fa4c0d | cb62d114 | slideshow | 2026-04-30 | — | 25 | 65.3 | wizard, slides, keys |
| 42 | 44a76517 | e8bdc514 | slideshow | 2026-07-10 | deepseek-v4-pro | 102 | 12.7 | slides, keys, touch |
| 43 | 5a62b5dc | — | slideshow | 2026-04-09 | Qwen3-Coder-480B-A35B-Instruct | 33 | 5.7 | slides, keys |
| 44 | 1de81b79 | ce7cfe1d | videogame | 2026-11-10 | gemini-3.8-flash | 1822 | 15.7 | modal, toast, raf, fx, fit |
| 45 | 2906dbdb | 64be1028 | videogame | 2026-08-17 | Kimi-K3 | 148 | 5.0 | toast, raf, keys, touch, audio |
| 46 | 519be986 | 326d8bc9 | videogame | 2026-09-10 | gemini-3.7-flash | 903 | 6.6 | parallax, raf, keys, touch, audio, fx, fit |
| 47 | 656156a0 | — | videogame | 2026-11-23 | gemini-3.8-flash | 791 | 6.6 | toast, raf, keys, touch, audio, fx, fit |
| 48 | a48a9aba | f60e7b1a | videogame | 2026-11-25 | gemini-3.8-flash | 1084 | 2.8 | wizard, toast, raf, keys, touch, submitScore, audio, fx, AndyArcade |
| 49 | bb3ebff9 | 13bdffc3 | videogame | 2026-07-03 | — | 395 | 9.5 | count, toast, raf, keys, touch, fit |
| 50 | bc62e1e2 | 8bf1e6ad | videogame | 2026-11-10 | gemini-3.8-flash | 1100 | 9.8 | modal, tabs, toast, raf, touch, fx, fit |
| 51 | c9d623f9 | 24a8cf77 | videogame | 2026-11-12 | gemini-3.8-flash | 784 | 12.1 | raf, keys, audio |
| 52 | e64cea75 | 0f9ecac6 | vr-aframe | 2026-09-11 | auto | 319 | 14.7 | wizard, modal |
| 53 | 012ac1bb | — | website | 2026-11-09 | grok-4.6 | 156 | 34.7 | form, parallax, raf, fit |
| 54 | 0872334b | — | website | 2026-04-15 | MiniMax-M2.5 | 29 | 51.7 | scrollJS, reveal, form |
| 55 | 1650d4ca | — | website | 2026-05-08 | — | 31 | 21.5 | reveal |
| 56 | 22324948 | — | website | 2026-04-30 | — | 119 | 83.5 | menu, scrollJS, form |
| 57 | 2513a4b2 | 3e54d293 | website | 2026-04-15 | gemma-4-31b-it | 18 | 17.0 | scrollJS, wizard |
| 58 | 3d12e0b7 | — | website | 2026-09-30 | MiniMax-M3 | 241 | 25.0 | menu, scrollJS, reveal, form, raf |
| 59 | 41dd5889 | — | website | 2026-10-26 | gemini-3.8-flash | 357 | 45.4 | menu, form, slides, raf, keys, touch, fit |
| 60 | 4732346f | — | website | 2026-10-26 | gemini-3.8-flash | 270 | 33.1 | form, raf |
| 61 | 4c736e02 | 149331a9 | website | 2026-05-12 | Kimi-K2.6 | 126 | 18.1 | menu, hdr, raf, fit |
| 62 | 58b7562f | — | website | 2026-04-15 | — | 23 | 65.3 | menu, reveal, wizard |
| 63 | 949118f3 | a92ec46d | website | 2026-08-31 | — | 1 | 57.1 | menu, scrollJS, hdr, form |
| 64 | b2001f57 | — | website | 2026-11-10 | gemini-3.8-flash | 784 | 63.9 | menu, scrollJS, form, toast, raf, keys, touch, audio, fx |
| 65 | d81fa40c | — | website | 2026-04-10 | nemotron-3-super-120b-a12b | 0 | 0.5 | — |
| 66 | e996d066 | — | website | 2026-09-30 | deepseek-v4-pro | 123 | 24.3 | reveal, form |
| 67 | ea772fd3 | — | website | 2026-11-09 | gemini-3.8-flash | 320 | 43.8 | menu, form, wizard, parallax, raf |
| 68 | f25cea11 | 6ae309a1 | website | 2026-04-15 | minimax-m2.7 | 47 | 47.8 | menu, reveal, form, wizard |
| 69 | f6ab337c | 6baac354 | website | 2026-09-11 | auto | 114 | 18.8 | scrollJS, form, toast |

## Appendice C — Link morti `href="#"` per etichetta (artifact attivi)

27 artifact su 69 contengono `href="#"` (81 occorrenze). Di queste, 67 sono `<a>` con testo o
icona leggibile (21 artifact) e sono classificate così:

| Etichetta | Link |
|---|---|
| Icone o link social | 17 |
| Voci di servizi/prodotti, CTA, loghi | 17 |
| Pagine istituzionali (contatti, blog, chi siamo, team, carriere, prezzi, documentazione, API reference, community) | 12 |
| Privacy policy / privacy | 11 |
| Termini (di servizio) / terms | 8 |
| Cookie policy | 1 |
| Icona senza etichetta | 1 |
| **Totale classificato** | **67** |
