/**
 * ProjectPreset — static catalog of typed project presets.
 * No DB storage. Read-only at runtime, same pattern as StyleTag.
 * Each preset defines structural output specs and modular prompt injection
 * for the Layer 1 system message.
 */

export interface PresetOutputSpec {
    /** Page model for generated output */
    pageModel: 'single_page' | 'multi_page' | 'slide_deck' | 'print_a4';

    /** Scroll / navigation model */
    sectionModel: 'scroll' | 'paginated' | 'masonry' | 'stepped_form';

    /**
     * Viewport mode — owns the layout framing that Layer A no longer dictates.
     * Drives the deterministic VIEWPORT MODE block in Layer B (buildPresetLayerFromPreset).
     * Absent = 'document_scroll' (legacy behaviour: a responsive scrollable document).
     * - document_scroll: responsive scrollable page (landing, website, article…)
     * - fullscreen_app:  fill the viewport, no page scroll, no document chrome (games, VR…)
     * - slide_deck:      one full-viewport slide per screen, keyboard/touch paging
     * - print:           fixed print canvas (poster/A4)
     */
    viewportModel?: 'document_scroll' | 'fullscreen_app' | 'slide_deck' | 'print';

    /** Recommended page/slide count (undefined = variable) */
    recommendedPageCount?: number;

    /** Aspect ratio for multi-page or print output */
    aspectRatio?: '16:9' | '4:3' | 'A4_portrait' | 'A4_landscape' | 'free';

    /** CSS block to be injected verbatim into generated output (print/slide size constraints) */
    cssConstraints?: string;

    /** True if output is intended for print / PDF export */
    printReady: boolean;

    /**
     * Structural instructions injected into the Layer 1 system message BEFORE
     * the base prePromptTemplate. Max ~500 tokens. Contains non-negotiable
     * format rules for this preset type.
     */
    systemPromptModule: string;
}

/**
 * Pre-reseed safety net (PP-018): Mongo-backed preset documents created before the
 * `viewportModel` field existed would otherwise fall back to `document_scroll`, which would
 * prepend a "RESPONSIVE DOCUMENT" framing to full-screen presets (games/slides) until the
 * catalog is reseeded. When the stored preset lacks `viewportModel`, inherit it from the
 * static catalog entry with the same id. Reseed remains MANDATORY — this only keeps the
 * deploy→reseed window safe.
 */
export function withStaticViewportFallback<T extends { outputSpec: PresetOutputSpec }>(
    preset: T,
    presetId: string,
): T {
    if (preset.outputSpec.viewportModel) return preset;
    const staticViewport = PRESET_MAP.get(presetId)?.outputSpec.viewportModel;
    if (!staticViewport) return preset;
    return { ...preset, outputSpec: { ...preset.outputSpec, viewportModel: staticViewport } };
}

export interface PresetTagDefaults {
    visualTags?: string[];
    paletteTags?: string[];
    typographyTags?: string[];
    layoutTags?: string[];
    toneTags?: string[];
    featureTags?: string[];
    audienceTags?: string[];
    sectorTags?: string[];
}

export interface PresetRecommendedModel {
    provider: string;
    modelId: string;
    label?: string;
}

/**
 * LLM selection guidance for this preset.
 * Rendered verbatim into the canonical preset-selection contract shared by
 * VibeClassify and VibePrefill. This is the ONLY template-selection authority:
 * there is no regex/deterministic override anywhere in the pipeline.
 */
export interface PresetSelectionSignals {
    /** Concrete evidence that SELECTS this preset. Written as short evidence clauses. */
    positive: string[];
    /** Evidence that FORBIDS this preset even when positive signals are present. */
    negative: string[];
    /** Presets this one is commonly confused with, plus the deciding discriminator. */
    confusedWith?: Array<{ presetId: string; discriminator: string }>;
}

export interface ProjectPreset {
    id: string;
    label: string;
    labelIt: string;
    labelEn: string;
    hint: string;
    icon: string;

    /** Optional governance/catalog metadata for persisted preset management. */
    category?: string;
    categoryLabel?: string;
    categoryHint?: string;
    tags?: string[];
    sortOrder?: number;
    isActive?: boolean;
    scope?: "global" | "user" | "project";
    status?: "draft" | "pending_review" | "published" | "archived";
    ownerUserId?: string;
    recommendedModel?: PresetRecommendedModel;

    outputSpec: PresetOutputSpec;
    defaultTags: PresetTagDefaults;

    /** Pre-filled brief template for the config popup. `{{projectName}}` is interpolated. */
    briefTemplate: string;

    /** Pre-filled style notes for the config popup. */
    styleTemplate: string;

    /** Up to 5 guiding questions shown in the brief discovery section of the config popup. */
    briefGuideQuestions: string[];

    /** LLM selection guidance — see PresetSelectionSignals. */
    selectionSignals?: PresetSelectionSignals;
}

const PRESET_META_BY_ID: Record<string, Partial<ProjectPreset>> = {
    neutral: {
        category: "blank",
        categoryLabel: "Blank",
        categoryHint: "Start clean",
        tags: ["blank", "freeform"],
        sortOrder: 0,
    },
    landing: {
        category: "web",
        categoryLabel: "Web",
        categoryHint: "Sites & forms",
        tags: ["conversion", "lead-gen", "cta"],
        sortOrder: 10,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Fast start" },
    },
    website: {
        category: "web",
        categoryLabel: "Web",
        categoryHint: "Sites & forms",
        tags: ["company", "services", "multi-section"],
        sortOrder: 20,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Balanced" },
    },
    "website-multipage": {
        category: "web",
        categoryLabel: "Web",
        categoryHint: "Sites & forms",
        tags: ["company", "services", "multi-page"],
        sortOrder: 25,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Balanced" },
    },
    form: {
        category: "web",
        categoryLabel: "Web",
        categoryHint: "Sites & forms",
        tags: ["wizard", "contact", "lead"],
        sortOrder: 30,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Clear UX" },
    },
    manifesto: {
        category: "print-graphic",
        categoryLabel: "Print & Graphic",
        categoryHint: "Poster, print, visual",
        tags: ["brand", "statement", "editorial"],
        sortOrder: 40,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Tone-first" },
    },
    a4poster: {
        category: "print-graphic",
        categoryLabel: "Print & Graphic",
        categoryHint: "Poster, print, visual",
        tags: ["a4", "poster", "pdf"],
        sortOrder: 50,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Print-ready" },
    },
    infographic: {
        category: "print-graphic",
        categoryLabel: "Print & Graphic",
        categoryHint: "Poster, print, visual",
        tags: ["data", "storytelling", "visual"],
        sortOrder: 60,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Data visual" },
    },
    "data-dashboard": {
        category: "data-analytics",
        categoryLabel: "Data & Analytics",
        categoryHint: "Grounded dashboards",
        tags: ["dataset", "dashboard", "kpi", "analytics"],
        sortOrder: 65,
        isActive: false,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Grounded analysis" },
    },
    slideshow: {
        category: "presentation",
        categoryLabel: "Presentation",
        categoryHint: "Slides & pitch",
        tags: ["deck", "pitch", "slides"],
        sortOrder: 70,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Pitch flow" },
    },
    keynote: {
        category: "presentation",
        categoryLabel: "Presentation",
        categoryHint: "Slides & pitch",
        tags: ["conference", "visual", "impact"],
        sortOrder: 80,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "High impact" },
    },
    videogame: {
        category: "game-xr",
        categoryLabel: "Game & XR",
        categoryHint: "Playable experiences",
        tags: ["game", "interactive", "arcade"],
        sortOrder: 90,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Gameplay-first" },
    },
    freerunner: {
        category: "game-xr",
        categoryLabel: "Game & XR",
        categoryHint: "Playable experiences",
        tags: ["runner", "arcade", "mobile"],
        sortOrder: 100,
        isActive: false,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Arcade flow" },
    },
    seriousgame: {
        category: "game-xr",
        categoryLabel: "Game & XR",
        categoryHint: "Playable experiences",
        tags: ["learning", "simulation", "training"],
        sortOrder: 110,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Learning UX" },
    },
    game3d: {
        category: "game-xr",
        categoryLabel: "Game & XR",
        categoryHint: "Playable experiences",
        tags: ["3d", "interaction", "scene"],
        sortOrder: 120,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Immersive scene" },
    },
    "vr-aframe": {
        category: "game-xr",
        categoryLabel: "Game & XR",
        categoryHint: "Playable experiences",
        tags: ["vr", "aframe", "immersive"],
        sortOrder: 130,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "VR scene" },
    },
    "interactive-story": {
        category: "game-xr",
        categoryLabel: "Game & XR",
        categoryHint: "Playable experiences",
        tags: ["story", "branching", "narrative"],
        sortOrder: 140,
        recommendedModel: { provider: "siliconflow", modelId: "MiniMaxAI/MiniMax-M3", label: "Narrative flow" },
    },
};

function withPresetMeta(preset: ProjectPreset): ProjectPreset {
    const meta = PRESET_META_BY_ID[preset.id] ?? {};
    return {
        ...preset,
        ...meta,
        category: meta.category ?? preset.category ?? "custom",
        categoryLabel: meta.categoryLabel ?? preset.categoryLabel ?? "Custom",
        categoryHint: meta.categoryHint ?? preset.categoryHint ?? "",
        tags: meta.tags ?? preset.tags ?? [],
        sortOrder: meta.sortOrder ?? preset.sortOrder ?? 999,
        isActive: meta.isActive ?? preset.isActive ?? true,
        scope: preset.scope ?? "global",
        status: preset.status ?? "published",
    };
}

// ─── Catalog ─────────────────────────────────────────────────────────────────

/**
 * Shared playability contract of every game preset (docs/specs/ARCADE_MODE_MVP.md §4). The Arcade
 * shell maps gamepads to exactly these keys and stores the score the game reports, so the
 * generated game never touches the Gamepad API or the network. Appended to each game module.
 */
export const ARCADE_PLAYABILITY_MODULE = `
ARCADE PLAYABILITY (platform contract, applies to every game):
CONTROLS
- Keyboard first, no mouse required. Movement: BOTH WASD and the arrow keys. Primary action: Space. Secondary action: Shift (also K). Start and confirm: Enter, and Space too (a phone has no Enter). Pause: P (also Escape).
- Read input with keydown/keyup listeners on window, using event.code with event.key as fallback, through one KEYS table, into a set of pressed keys that the game loop polls. Call event.preventDefault() for the keys you use so the page never scrolls.
- The platform maps USB gamepads and arcade sticks onto exactly these keys: never use the Gamepad API or an engine gamepad plugin, and never bind core actions to other keys.
- Show a controls legend on the start screen and on the pause screen, for example "WASD / arrows move · SPACE jump · ENTER start · P pause", large enough to read from a sofa. When window.AndyArcade && AndyArcade.isTouch, show the touch legend instead ("stick moves · A jump", "swipe to move · tap to jump").
ARCADE SDK (window.AndyArcade, provided by the platform; never define it yourself)
- Every call is guarded, because a downloaded copy of the game runs without the SDK: if (window.AndyArcade) { ... }. Without it the game still plays with the keyboard.
- Touch and mobile: never write touch controls, on-screen buttons, virtual joysticks, swipe detection or gesture code, and never load a touch or gesture library. Once, at startup, call AndyArcade.configure({ touch, buttons, orientation }). The SDK draws the controls on phones and tablets only, turns them into the same keys as the keyboard, and locks the page against scrolling, zooming, text selection and long-press menus.
  - touch "dpad": platformers, mazes, grid and puzzle movement. "joystick": free top-down movement, shooters, racers, arenas. "swipe": lanes, runners, snake, falling blocks (a swipe taps the arrow key, a tap presses Space). "tap": one-button games (touching the screen holds Space). "pointer": only when aiming or dragging is the game itself; then read pointerdown/pointermove/pointerup (never mouse-only events) and still keep a keyboard path.
  - buttons: the face buttons the game uses, ["a"] = Space, ["a","b"] = Space and Shift (also "x" = K, "y" = P); [] for swipe or tap games.
  - orientation: "landscape" or "portrait", the one the playfield is designed for, or "any".
  - With "dpad" or "joystick" the controls cover the two bottom corners (about 190 px high): keep score, lives and essential HUD at the top of the screen.
- Layout: draw on one canvas at a fixed internal resolution (for example 960x540 landscape or 540x960 portrait) and call AndyArcade.fit(canvas, width, height): it letterboxes the canvas to any screen and keeps it fitted on resize and rotation. Never size the game from window.innerWidth in a way that crops it, and never let the page scroll.
- Pause: AndyArcade.on("pause", pauseGame) and AndyArcade.on("resume", resumeGame). The console's own menu calls them; P still toggles pause from the keyboard.
- Feedback: AndyArcade.vibrate(20) on hits, deaths and level-ups (the SDK ignores it where vibration does not exist).
- Saves, when the game has progress worth keeping (unlocked levels, upgrades, settings): AndyArcade.load(key) and AndyArcade.save(key, value) return promises; key short lowercase ("progress"), value small JSON. load resolves null when nothing is saved. Load once on the start screen, save at level ends and checkpoints (never every frame), and end every call with .catch(() => {}): outside the Arcade they reject and the game plays on from the start.
- Audio: the SDK resumes every AudioContext on the first tap or key press and shows a "tap to play" splash while audio is locked; still resume your context on the first key press as below.
STRUCTURE
- The game is one full screen and nothing else: no website, scrolling page, navigation bar, chat, text field, form, link or iframe around or before it. In the Arcade links and popups are blocked and a controller cannot click or type, so every screen must work with the keys of the playability contract alone.
- Start screen, play, pause, game over, and an instant restart (under one second) with Enter or Space. Auto-pause when the page is hidden (visibilitychange).
- Progression: at least 3 levels or waves, OR for endless and score-attack games escalating named tiers ("ZONE 2") every 30-45 seconds. Introduce one new element per level; a boss or milestone every 3-5 levels.
- Level 1 opens with 3-5 safe seconds and one-verb prompts ("SPACE to jump") that disappear after first use. No text walls.
- Fairness: never an unavoidable hazard, at least 0.4 s of reaction time at the current speed. Hand-made levels are data arrays checked at load for reachability or solvability.
- Fit any screen without scrolling (AndyArcade.fit above); HUD text at least 24px at the internal resolution; the HUD shows score, level or tier, lives and multiplier.
GAME FEEL
- Update in fixed 1/60 s steps with an accumulator (cap catch-up at 5 steps, clamp dt) and render separately; never tie speed to the frame rate.
- Every player action gets an immediate response: a sound, a particle burst or a flash. Short screen shake (decaying, opposite to the hit), 40-80 ms hit-stop on strong hits, easing on all motion, floating score pop-ups. Pool particles and bullets with a hard cap (about 300).
- Accessibility: never convey essential information by colour alone (add shape or icon), colour-blind-safe palette, a reduced-motion toggle in the pause screen that disables shake, flashes and parallax (default from prefers-reduced-motion), no flashing faster than 3 times per second.
SCORE
- Integer score with a combo or multiplier (for example a 2 s chain window, x1 to x8, reset on hit) and risk-reward bonuses, so better play means a clearly higher score. No score that grows while idle.
- At game over call exactly once: if (window.AndyArcade) window.AndyArcade.submitScore(finalScore), with finalScore an integer >= 0. The platform keeps the leaderboard and asks the player's name: do not build a remote leaderboard, a name prompt or any network call. Show "NEW BEST" against the best score of the current session, kept in memory.
LIBRARIES AND AUDIO
- Prefer plain Canvas 2D; use Phaser 3.90.0 only when the genre needs it, Matter.js 0.20.0 for physics puzzles, three.js 0.160.0 (no addons: OrbitControls and loaders do not exist in that build) only for 3D. One engine per game, exact pinned URLs, plain <script src> tags, never type="module" or import maps. Do not use p5 for arcade games.
- Sound is procedural, never audio files: Web Audio oscillators, or ZzFX from https://cdn.jsdelivr.net/npm/zzfx@1.4.0/ZzFXMicro.min.js (then call zzfxX.resume() on the first key press). Resume audio on the first key press of the start screen and wrap every sound call in try/catch.
- After the library tags, check the engine global exists; if the CDN failed, show a visible "Could not load the game engine, reload to try again" message instead of a blank page. Never fetch anything else from the network.
ORIGINALITY
- When the request cites an existing game, borrow its mechanics only: invent the title, the characters, the art, the music and the level layouts. Never reproduce names, characters, logos, sprites, maze layouts or jingles of existing games.`;

const RAW_PRESET_CATALOG: ProjectPreset[] = [

    // ── NEUTRAL ──
    {
        id: "neutral",
        label: "Vuoto / Neutro", labelIt: "Vuoto / Neutro", labelEn: "Blank / Neutral",
        hint: "Parti da una tela bianca",
        icon: "Sparkles",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            systemPromptModule: "",
        },
        defaultTags: {},
        briefTemplate: "",
        styleTemplate: "",
        briefGuideQuestions: [
            "Qual è lo scopo principale di questa pagina?",
            "Chi è il pubblico target?",
            "Qual è il messaggio principale da comunicare?",
        ],
        selectionSignals: {
            positive: [
                "the request names no recognisable deliverable and no output format",
                "exploratory or open-ended request (\"something for X\", \"an idea about Y\")",
                "evidence is genuinely ambiguous after applying the whole procedure",
            ],
            negative: [
                "the request explicitly names any deliverable (site, page, deck, poster, form, game, dashboard)",
            ],
            confusedWith: [
                { presetId: "landing", discriminator: "neutral is the ambiguity fallback; landing requires an explicitly stated single conversion goal. Never use landing as a generic fallback." },
            ],
        },
    },

    // ── LANDING PAGE ──
    {
        id: "landing",
        label: "Landing Page", labelIt: "Landing Page", labelEn: "Landing Page",
        hint: "Singola pagina orientata conversione",
        icon: "LayoutTemplate",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            systemPromptModule: `FORMATO OUTPUT - LANDING PAGE:
Genera una singola pagina orientata a una conversione primaria. Non trasformarla in un sito istituzionale.
STRUTTURA OBBLIGATORIA:
1. HERO conversion-first: nome/offerta, promessa misurabile, microcopy di fiducia e CTA primaria immediata.
2. PAIN / JOB-TO-BE-DONE: problema concreto del pubblico, costo dell'inazione, motivo per cui serve ora.
3. SOLUZIONE: 3-5 benefici espressi come risultati, non come semplici feature.
4. PROVA: testimonial, loghi, numeri, casi o garanzie; se mancano dati, crea placeholder credibili e chiaramente sostituibili.
5. OFFERTA / PROCESSO: cosa riceve l'utente, come funziona, tempi, step o pricing se rilevante.
6. OBIEZIONI: FAQ breve su prezzo, tempi, rischio, supporto o requisiti.
7. CTA FINALE: ripeti la stessa azione primaria con rassicurazione finale.
CRITERIO DI RIUSCITA:
- Ogni sezione deve ridurre attrito o aumentare desiderio verso la stessa CTA.
- La pagina deve essere leggibile anche scansionandola in 30 secondi.
- Evita sezioni generiche come "Chi siamo" se non aiutano direttamente la conversione.`,
        },
        defaultTags: {
            layoutTags: ["layout:hero-first"],
            featureTags: ["feat:contact-form"],
        },
        briefTemplate: "Landing page per {{projectName}}. Obiettivo: convertire [pubblico] verso una singola azione: [lead / acquisto / prenotazione / demo]. Problema da risolvere: [...]. Promessa principale: [...]. Prove disponibili: [testimonial, numeri, clienti, garanzia]. Offerta o incentivo: [...]. Sezioni richieste: hero, problema, benefici, prova, processo/offerta, FAQ, CTA finale.",
        styleTemplate: "Conversione prima dello stile: gerarchia forte, CTA ricorrente, blocchi brevi, proof visibile, ritmo alternato tra promessa, prova e azione.",
        briefGuideQuestions: [
            "Qual è la singola azione che vuoi che il visitatore compia?",
            "Quali sono i 3 principali benefici del tuo prodotto/servizio?",
            "Chi è il cliente ideale (settore, ruolo, problema)?",
            "Hai testimonianze o dati di prova da includere?",
            "Hai un'offerta o incentivo per la conversione (prova gratuita, sconto, ecc.)?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: landing page, squeeze page, waitlist page, promo page, launch page",
                "one single conversion goal drives the whole page (sign-up, demo, pre-order, lead)",
                "the request talks about a campaign, an offer, or a single CTA",
            ],
            negative: [
                "the request asks to present a company, its identity, its services and its team (that is website)",
                "the request describes gameplay mechanics",
            ],
            confusedWith: [
                { presetId: "website", discriminator: "landing = one conversion, one CTA, one offer. website = institutional orientation across several sections (about, services, method, proof, contacts)." },
            ],
        },
    },

    // ── WEBSITE ──
    {
        id: "website",
        label: "Website", labelIt: "Website", labelEn: "Website",
        hint: "Sito multi-sezione classico",
        icon: "Files",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            systemPromptModule: `FORMATO OUTPUT - WEBSITE:
Genera un sito one-page completo per orientare, spiegare e creare fiducia. Non farlo sembrare una landing a una sola offerta.
STRUTTURA OBBLIGATORIA:
1. HEADER: identita, navigazione con anchor, CTA secondaria o contatto.
2. HERO ISTITUZIONALE: chi e il progetto, per chi lavora, valore principale.
3. ABOUT / POSIZIONAMENTO: storia breve, differenza competitiva, contesto.
4. SERVIZI / PRODOTTI: card chiare con problema risolto, output, destinatario.
5. METODO / PROCESSO: 3-5 step che spiegano come si lavora o come si compra.
6. PROVE / PORTFOLIO: casi, risultati, gallery o esempi sostituibili.
7. TEAM / CREDENZIALI: persone, competenze, certificazioni o partner se rilevanti.
8. FAQ / CONTATTI / FOOTER: domande pratiche, form, canali, informazioni legali.
CRITERIO DI RIUSCITA:
- La pagina deve rispondere a "chi siete", "cosa fate", "perche fidarsi", "come iniziare".
- Ogni sezione deve avere un anchor ID coerente con la navigazione.
- La CTA e importante ma non deve schiacciare la funzione informativa del sito.`,
        },
        defaultTags: {
            layoutTags: ["layout:hero-first"],
            featureTags: ["feat:contact-form", "feat:testimonials", "feat:portfolio-grid"],
        },
        briefTemplate: "Website istituzionale per {{projectName}}. Scopo: presentare identita, servizi/prodotti, metodo, prove e canali di contatto. Pubblico: [...]. Servizi principali: [...]. Differenza competitiva: [...]. Elementi da includere: [portfolio, team, FAQ, contatti, partner, gallery]. Tono desiderato: [...].",
        styleTemplate: "Sito orientato alla fiducia: navigazione chiara, sezioni riconoscibili, contenuti scansionabili, card informative e contatti facili da trovare.",
        briefGuideQuestions: [
            "Quali sezioni del sito sono prioritarie?",
            "Quanti servizi/prodotti vuoi mostrare?",
            "Hai un portfolio o casi studio da includere?",
            "Come vuoi che i visitatori ti contattino?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: company website, product website, corporate site, brand site, agency site, business site, sito aziendale, sito prodotto",
                "the request asks to present a company, a product line, or a service catalogue to visitors",
                "several distinct informational sections are implied or listed (hero, about, services, process, portfolio, team, FAQ, contacts)",
                "modern web-production stack is named: React, Next.js, Tailwind CSS, Framer Motion, GSAP, Lenis, ScrollTrigger, shadcn",
                "web-craft ambition is named: Awwwards, FWA, award-winning, micro-interactions, scroll storytelling, parallax, kinetic typography",
            ],
            negative: [
                "the request describes concrete gameplay mechanics (score, lives, HUD, win/lose, controls, retry)",
                "the request asks for slides, a printable page, or a dataset dashboard",
            ],
            confusedWith: [
                { presetId: "videogame", discriminator: "Animation, motion, interaction, micro-interaction, kinetic, immersive, engaging and Awwwards-level are ordinary marketing-website craft vocabulary. They are NEVER gameplay evidence. Selecting a game preset requires the mechanic vocabulary listed in STEP 2." },
                { presetId: "landing", discriminator: "website = multi-section orientation and trust-building. landing = one conversion goal." },
            ],
        },
    },

    // ── WEBSITE MULTIPAGE ──
    // Pages in one document, routed by the platform (Andy.site). The PAGES block of Layer B comes
    // from pageModel 'multi_page' (buildPresetLayerFromPreset); this module only says which pages.
    {
        id: "website-multipage",
        label: "Website multipagina", labelIt: "Website multipagina", labelEn: "Multi-page website",
        hint: "Sito con piu pagine e menu",
        icon: "Files",
        outputSpec: {
            pageModel: 'multi_page',
            sectionModel: 'scroll',
            viewportModel: 'document_scroll',
            recommendedPageCount: 4,
            printReady: false,
            systemPromptModule: `FORMATO OUTPUT - WEBSITE MULTIPAGINA:
Genera un sito di 3-6 pagine in un solo documento, con un menu che porta a ciascuna pagina.
PAGINE:
1. home: chi e il progetto, per chi lavora, valore principale, rimandi alle altre pagine.
2. una pagina per ogni tema principale (servizi, prodotti, eventi, news): gli elementi che si ripetono sono una lista dati (DATA LISTS), con una pagina di dettaglio quando l'elemento ha piu contenuto di una card.
3. chi-siamo: storia breve, metodo, persone o credenziali se rilevanti.
4. contatti: canali, orari, luogo e il modulo di contatto.
CRITERIO DI RIUSCITA:
- Ogni pagina ha un titolo h1 o h2 descrittivo e contenuto completo, mai segnaposto vuoti.
- Ogni voce del menu porta a una pagina esistente; header e footer sono gli stessi per tutte le pagine.
- La home rimanda con link alle pagine interne.`,
        },
        defaultTags: {
            layoutTags: ["layout:hero-first"],
            featureTags: ["feat:contact-form"],
        },
        briefTemplate: "Sito multipagina per {{projectName}}. Pagine: [home, servizi/prodotti, chi siamo, contatti]. Pubblico: [...]. Servizi o prodotti principali: [...]. Elementi da includere: [team, gallery, FAQ, contatti]. Tono desiderato: [...].",
        styleTemplate: "Sito a pagine: menu chiaro con la pagina attiva evidenziata, header e footer uguali su tutte le pagine, contenuti scansionabili.",
        briefGuideQuestions: [
            "Quali pagine deve avere il sito?",
            "Cosa deve contenere ciascuna pagina?",
            "Come vuoi che i visitatori ti contattino?",
        ],
        selectionSignals: {
            positive: [
                "several pages are named or asked for: pagine, pagina servizi, pagina contatti, multi-page, sito con menu",
                "a menu with distinct destinations (home, servizi, chi siamo, contatti) is described",
            ],
            negative: [
                "the request asks for a one-page site, a single scrolling page, or a landing page",
                "the request describes gameplay mechanics",
            ],
            confusedWith: [
                { presetId: "website", discriminator: "website-multipage = separate pages reached from a menu. website = one scrolling page with sections." },
            ],
        },
    },

    // ── FORM ──
    {
        id: "form",
        label: "Form", labelIt: "Form", labelEn: "Form",
        hint: "Raccolta lead e contatti con step guidati",
        icon: "FormInput",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'stepped_form',
            printReady: false,
            systemPromptModule: `FORMATO OUTPUT - FORM / WIZARD:
Genera un flusso guidato di raccolta dati, non una pagina contatti generica.
STRUTTURA OBBLIGATORIA:
1. INTRO: cosa verra raccolto, tempo stimato, beneficio per l'utente.
2. PROGRESSO: stepper o progress bar con stato corrente sempre comprensibile.
3. STEP 1 - QUALIFICAZIONE: pochi campi essenziali per capire utente/scopo.
4. STEP 2 - DETTAGLI: informazioni specifiche, preferenze, budget o contesto.
5. STEP 3 - REVIEW: riepilogo leggibile, modifica rapida, consenso/privacy se rilevante.
6. SUCCESS STATE: conferma, prossimi passi, tempi di risposta, contatto alternativo.
REGOLE UX:
- Ogni step deve avere un obiettivo chiaro e massimo 3-5 input visibili.
- Step, validazione, riepilogo, invio e conferma li gestisce il runtime dei moduli della piattaforma (vedi il contratto del modulo): tu scegli campi, step, etichette e testi.
- Non scrivere gestori di invio, validazione JavaScript o messaggi di successo simulati.`,
        },
        defaultTags: {
            featureTags: ["feat:contact-form"],
            toneTags: ["tone:friendly-casual"],
        },
        briefTemplate: "Form guidato per {{projectName}}. Scopo: raccogliere [lead / preventivo / iscrizione / onboarding / feedback]. Dati richiesti: [...]. Step previsti: [qualificazione, dettagli, preferenze, riepilogo]. Cosa succede dopo l'invio: [...]. Requisiti di validazione/privacy: [...].",
        styleTemplate: "Workflow chiaro e rassicurante: pochi campi per step, progresso evidente, errori leggibili, riepilogo finale e conferma operativa.",
        briefGuideQuestions: [
            "Quali informazioni vuoi raccogliere dall'utente?",
            "Quanti step logici ha il processo?",
            "Cosa succede dopo l'invio del form (conferma, reindirizzamento)?",
            "Hai requisiti di validazione particolari?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: form, wizard, survey, questionnaire, booking flow, registration flow, onboarding flow, modulo, questionario, prenotazione",
                "the deliverable's purpose is collecting structured data across steps",
                "fields, validation, steps, progress, or a submit confirmation are described",
            ],
            negative: [
                "an informational page that merely includes a contact section (that is landing or website)",
            ],
            confusedWith: [
                { presetId: "landing", discriminator: "form = the data collection IS the deliverable. landing = the form is one section serving a conversion page." },
            ],
        },
    },

    // ── MANIFESTO ──
    {
        id: "manifesto",
        label: "Manifesto", labelIt: "Manifesto", labelEn: "Manifesto",
        hint: "Pagina identità, valori e dichiarazione d'intenti",
        icon: "RectangleEllipsis",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            systemPromptModule: `FORMATO OUTPUT - MANIFESTO:
Genera una dichiarazione identitaria ad alto impatto. Non e una landing commerciale e non e un poster evento.
STRUTTURA OBBLIGATORIA:
1. APERTURA: titolo/claim memorabile che esprime una posizione netta.
2. TESI: cosa sostiene il brand/progetto e perche conta ora.
3. ANTAGONISTA / PROBLEMA: cosa viene rifiutato, superato o corretto.
4. PRINCIPI: 5-7 valori operativi, ciascuno con frase breve e concreta.
5. VISIONE: futuro desiderato, cambiamento promesso, conseguenza culturale o pratica.
6. IMPEGNI: cosa il progetto promette di fare e cosa chiede alla community.
7. FIRMA: nome, data o luogo simbolico, chiusura solenne.
CRITERIO DI RIUSCITA:
- Il testo deve sembrare intenzionale, non pubblicitario.
- Ogni principio deve essere azionabile, non un valore astratto isolato.
- Usa ritmo editoriale: frasi brevi, contrasti, ripetizioni controllate, climax finale.`,
        },
        defaultTags: {
            visualTags: ["visual:bold"],
            toneTags: ["tone:inspirational", "tone:authoritative-expert"],
            typographyTags: ["typo:display-bold"],
        },
        briefTemplate: "Manifesto per {{projectName}}. Posizione centrale: [...]. Pubblico chiamato in causa: [...]. Problema o mentalita da superare: [...]. Principi irrinunciabili: [...]. Visione di futuro: [...]. Azione richiesta al lettore: [aderire, cambiare comportamento, sostenere, partecipare].",
        styleTemplate: "Editoriale e assertivo: tipografia protagonista, ritmo retorico, blocchi manifesto, contrasti netti e una chiusura memorabile.",
        briefGuideQuestions: [
            "Qual è il valore o principio fondante che vuoi dichiarare?",
            "Chi deve sentirsi chiamato in causa da questo manifesto?",
            "Quali sono i 3-5 valori irrinunciabili?",
            "Qual è l'azione che chiedi al lettore?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: manifesto, declaration, statement of values, editorial position piece",
                "the deliverable's purpose is asserting a position, principles, or a vision — not selling or informing",
            ],
            negative: [
                "a commercial page with an offer and a CTA",
            ],
            confusedWith: [
                { presetId: "landing", discriminator: "manifesto persuades by conviction and has no commercial CTA. landing persuades toward one commercial action." },
            ],
        },
    },

    // ── SLIDESHOW ──
    {
        id: "data-dashboard",
        label: "Data Dashboard", labelIt: "Dashboard Dati", labelEn: "Data Dashboard",
        hint: "Dashboard grounded su dataset allegati, KPI, filtri e analisi runtime",
        icon: "ChartColumn",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'masonry',
            printReady: false,
            systemPromptModule: `FORMATO OUTPUT - DATA DASHBOARD:
Genera una dashboard operativa grounded su dataset allegati. Questo preset resta nascosto nel catalogo standard finche il runtime dati pubblico non e completo.
STRUTTURA OBBLIGATORIA:
1. DATA SUMMARY: nome dataset, righe/colonne note se disponibili, copertura e limiti.
2. KPI STRIP: 3-6 metriche prioritarie, con formula o origine dichiarata.
3. FILTER BAR: periodo, segmento, categoria, area o altre dimensioni filtrabili.
4. VISUAL AREA: grafici leggibili per trend, confronto, distribuzione o ranking.
5. EXPLORATION TABLE: tabella compatta con colonne chiave e stato vuoto/loading.
6. INSIGHT PANEL: anomalie, domande suggerite, azioni operative, incertezza esplicita.
VINCOLI:
- Non inventare numeri: se mancano dati, usa placeholder marcati come da collegare al runtime.
- Deve sembrare uno strumento di analisi, non una pagina marketing.
- Evidenzia sempre metrica, dimensione, filtro e origine dati di ogni visualizzazione.`,
        },
        defaultTags: {
            visualTags: ["visual:corporate"],
            layoutTags: ["layout:dense-info"],
            featureTags: [],
        },
        briefTemplate: "Dashboard dati per {{projectName}}. Dataset o fonte: [...]. Utenti: [operations / management / analyst]. Domande principali: [...]. KPI prioritari: [...]. Dimensioni di filtro: [periodo, categoria, area, canale]. Output atteso: KPI, grafici, tabella esplorativa, insight e limiti dichiarati.",
        styleTemplate: "Operativa e leggibile: KPI in alto, filtri sempre visibili, densita controllata, grafici etichettati, tabella grounded e pannello insight con incertezza esplicita.",
        briefGuideQuestions: [
            "Quali KPI o metriche sono prioritari?",
            "Qual è la tabella o entità principale del dataset?",
            "Quali filtri e segmentazioni servono agli utenti?",
            "Quali domande analitiche devono trovare risposta nella dashboard?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: dashboard, analytics dashboard, BI dashboard, cruscotto, KPI board",
                "the request asks to ANALYSE a dataset: KPI, filters, segments, trends, drill-down, exploration table",
                "a dataset is attached (.csv, .xlsx, .json, .sql, .parquet) AND analytical intent is stated in the text",
            ],
            negative: [
                "a marketing page that merely displays a few statistics or counters",
                "a dataset is attached but no analytical intent is stated",
            ],
            confusedWith: [
                { presetId: "infographic", discriminator: "data-dashboard is an interactive analysis tool with filters and live data. infographic is a fixed visual narrative about data." },
            ],
        },
    },

    {
        id: "slideshow",
        label: "Presentation / Pitch", labelIt: "Presentazione / Pitch", labelEn: "Presentation / Pitch",
        hint: "Deck ordinato per pitch, meeting e review",
        icon: "Presentation",
        outputSpec: {
            pageModel: 'slide_deck',
            sectionModel: 'paginated',
            recommendedPageCount: 10,
            aspectRatio: '16:9',
            printReady: true,
            cssConstraints: `/* SLIDE CONSTRAINTS — 16:9 */
:root { --slide-w: 1270px; --slide-h: 714px; }
.slide {
  width: var(--slide-w);
  height: var(--slide-h);
  overflow: hidden;
  page-break-after: always;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 60px 80px;
  box-sizing: border-box;
}
@page { size: 1270px 714px; margin: 0; }
@media print { body { margin: 0; } .slide { page-break-after: always; } }`,
            viewportModel: 'slide_deck',
            systemPromptModule: `FORMATO OUTPUT - PRESENTATION / PITCH 16:9:
Crea un deck argomentativo, navigabile e stampabile. Deve aiutare una riunione, un pitch o una review, non imitare una keynote da palco.
VINCOLI TECNICI:
- Ogni slide e un div.slide di 1270x714px.
- Nessun contenuto deve uscire da queste dimensioni.
- Navigazione con controlli prev/next o tastiera e slide counter visibile.
- Esportabile come PDF 16:9: una slide = una pagina.
STRUTTURA CONSIGLIATA:
1. Cover: titolo, contesto, autore/data.
2. Executive summary: 3 messaggi chiave.
3. Problema / opportunita.
4. Audience / mercato / scenario.
5. Soluzione o proposta.
6. Prove: dati, esempi, casi o benchmark.
7. Piano: step, timeline, responsabilita.
8. Rischi / tradeoff / mitigazioni.
9. Decisione richiesta o next steps.
10. Chiusura con CTA.
CRITERIO DI RIUSCITA:
- Ogni slide deve avere un unico punto principale.
- Usa titoli assertivi, non etichette vaghe.
- Massimo 5 bullet per slide, testo corpo grande e leggibile.`,
        },
        defaultTags: {
            visualTags: ["visual:corporate"],
            typographyTags: ["typo:sans-serif-clean"],
        },
        briefTemplate: "Presentazione / pitch per {{projectName}}. Obiettivo: [convincere, aggiornare, vendere, formare, decidere]. Audience: [...]. Contesto: [...]. Messaggi chiave: [...]. Dati o prove disponibili: [...]. Decisione o azione richiesta alla fine: [...]. Numero slide desiderato: [...].",
        styleTemplate: "Deck chiaro e argomentativo: una tesi per slide, titoli assertivi, visual di supporto, ritmo ordinato e conclusione orientata alla decisione.",
        briefGuideQuestions: [
            "Qual è l'obiettivo della presentazione (vendita, formazione, pitch, report)?",
            "A quante slide punti circa?",
            "Chi è l'audience e qual è il contesto (riunione interna, cliente, conferenza)?",
            "Hai contenuti/dati specifici da includere?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: presentation, slide deck, deck, pitch deck, slides, presentazione, carousel narrative",
                "the deliverable is consumed one screen at a time in a meeting, review, or investor pitch",
                "a slide count, an agenda, or a slide-by-slide outline is described",
            ],
            negative: [
                "a scrolling page that merely has full-height sections",
            ],
            confusedWith: [
                { presetId: "keynote", discriminator: "slideshow = argumentative working deck for a meeting/review/pitch (text, data, plan). keynote = high-impact stage or launch deck driven by visual impact." },
            ],
        },
    },

    // ── KEYNOTE ──
    {
        id: "keynote",
        label: "Conference Keynote", labelIt: "Keynote conferenza", labelEn: "Conference Keynote",
        hint: "Slide visuali ad alto impatto per palco o launch",
        icon: "GalleryVertical",
        outputSpec: {
            pageModel: 'slide_deck',
            sectionModel: 'paginated',
            recommendedPageCount: 15,
            aspectRatio: '16:9',
            printReady: true,
            cssConstraints: `/* KEYNOTE CONSTRAINTS — 16:9 FULL BLEED */
:root { --slide-w: 1920px; --slide-h: 1080px; }
.slide {
  width: var(--slide-w);
  height: var(--slide-h);
  overflow: hidden;
  page-break-after: always;
  position: relative;
  box-sizing: border-box;
}
@page { size: 1920px 1080px; margin: 0; }`,
            viewportModel: 'slide_deck',
            systemPromptModule: `FORMATO OUTPUT - CONFERENCE KEYNOTE:
Crea una sequenza visuale da palco, launch o all-hands. Deve avere momenti memorabili, non un deck di bullet.
VINCOLI TECNICI:
- Ogni slide e 1920x1080px full HD.
- Prevalenza di visual, parole chiave, numeri grandi e ritmo scenico.
- Navigazione keyboard-friendly e slide counter discreto.
ARCO NARRATIVO:
1. Opening hook: frase o immagine che imposta tensione.
2. Context shift: perche il tema conta adesso.
3. Problem reveal: cosa non funziona piu.
4. Insight: nuova chiave di lettura.
5. Vision: dove si vuole arrivare.
6. Proof moments: dati, demo, citazioni o esempi in slide distinte.
7. Commitment: cosa cambia concretamente.
8. Closing line: chiusura breve, ricordabile, orientata all'azione.
CRITERIO DI RIUSCITA:
- Ogni slide deve sembrare un momento, non una pagina documento.
- Evita liste lunghe; usa massimo una frase dominante o un dato per slide.
- Alterna slide emotive, numeriche, citazionali e di sintesi.`,
        },
        defaultTags: {
            visualTags: ["visual:bold", "visual:futuristic"],
            typographyTags: ["typo:display-bold"],
        },
        briefTemplate: "Keynote conferenza per {{projectName}}. Tema centrale: [...]. Durata stimata: [...]. Pubblico in sala: [...]. Tensione iniziale: [...]. Insight da far ricordare: [...]. Momenti chiave: [dato, citazione, demo, reveal]. Chiusura desiderata: [...].",
        styleTemplate: "Scenica e memorabile: full-bleed visual, parole chiave grandi, contrasti netti, ritmo da palco e pochissimo testo per slide.",
        briefGuideQuestions: [
            "Qual è il messaggio che rimane in testa dopo la presentazione?",
            "Hai immagini emotive o icone di brand da usare?",
            "Qual è il tono: ispirazionale, tecnico, visionario?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: keynote, stage presentation, conference talk, launch keynote",
                "the deck's purpose is visual impact in front of an audience rather than dense argument",
            ],
            negative: [
                "an internal review or working deck with tables and detailed plans (that is slideshow)",
            ],
            confusedWith: [
                { presetId: "slideshow", discriminator: "keynote optimises for spectacle and a single message per slide. slideshow optimises for argument and decision support." },
            ],
        },
    },

    // ── A4 POSTER ──
    {
        id: "a4poster",
        label: "A4 Poster", labelIt: "A4 Poster", labelEn: "A4 Poster",
        hint: "Layout singola pagina stampabile come PDF A4",
        icon: "FileImage",
        outputSpec: {
            pageModel: 'print_a4',
            sectionModel: 'scroll',
            aspectRatio: 'A4_portrait',
            printReady: true,
            cssConstraints: `/* A4 PRINT CONSTRAINTS */
:root { --page-w: 210mm; --page-h: 297mm; }
body {
  width: var(--page-w);
  height: var(--page-h);
  margin: 0 auto;
  overflow: hidden;
  box-sizing: border-box;
  font-size: 12pt;
}
.page {
  width: var(--page-w);
  height: var(--page-h);
  padding: 1.5cm;
  box-sizing: border-box;
  overflow: hidden;
  position: relative;
}
@page { size: A4 portrait; margin: 0; }
@media print {
  html, body { width: var(--page-w); height: var(--page-h); }
  .page { page-break-after: always; }
}`,
            viewportModel: 'print',
            systemPromptModule: `FORMATO OUTPUT - DOCUMENTO A4 STAMPABILE:
Genera uno o piu fogli A4 pronti per PDF/stampa. La priorita e controllo del formato, gerarchia e assenza di overflow.
VINCOLI TECNICI:
- Ogni pagina deve usare una classe .page con dimensioni A4 portrait, margini sicuri e overflow nascosto.
- Non usare controlli form reali per campi compilabili su carta: rappresentali come linee, box vuoti o aree tratteggiate.
- Evita viewport unit, position fixed e testo troppo piccolo; il contenuto deve restare dentro il foglio.
- Se il contenuto richiede piu spazio, crea pagine A4 successive invece di comprimere illeggibilmente.
SCEGLI IL SOTTOTIPO DAL BRIEF:
1. POSTER / LOCANDINA: titolo dominante, visual o claim centrale, info evento/prodotto, contatti, QR/link e footer.
2. FLYER / SCHEDA PROMO: promessa, benefici, offerta, dettagli pratici, CTA e contatti.
3. WORKSHEET / CANVAS: intestazione, campi anagrafici, prompt guidati, aree vuote compilabili, note e riepilogo.
4. DOCUMENTO / REPORT: copertina, sezioni numerate, callout, tabelle leggere, footer con pagina.
5. GUIDA FACILITATORE: badge staff, obiettivi, timeline fasi, materiali, istruzioni operative, tips e checklist.
CRITERIO DI RIUSCITA:
- In stampa B/N la gerarchia deve restare chiara.
- Le informazioni essenziali devono essere leggibili a colpo d'occhio.
- Ogni foglio deve avere uno scopo unico: promuovere, spiegare, guidare o raccogliere.`,
        },
        defaultTags: {
            visualTags: ["visual:bold"],
            typographyTags: ["typo:display-bold"],
        },
        briefTemplate: "Documento A4 stampabile per {{projectName}}. Tipo: [locandina evento / flyer promo / scheda informativa / worksheet / guida staff]. Titolo principale: [...]. Informazioni obbligatorie: [data, luogo, prezzo, contatto, QR/link, sponsor]. Gerarchia: cosa deve vedersi per primo, secondo e terzo. Uso finale: [stampa, PDF, distribuzione, workshop].",
        styleTemplate: "Print-ready prima di tutto: gerarchia netta, margini sicuri, nessun overflow, campi compilabili come linee stampabili, informazioni essenziali leggibili anche in bianco e nero.",
        briefGuideQuestions: [
            "È per stampa in bianco/nero o a colori?",
            "Qual è il titolo principale o evento?",
            "Quali informazioni essenziali devono stare nel foglio (data, luogo, contatti)?",
            "Hai un logo o immagine da includere?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: poster, flyer, leaflet, A4, locandina, volantino, printable page, PDF to print",
                "print output, print margins, paper format, or PDF export is requested",
            ],
            negative: [
                "any request for scrolling, navigation, or interactivity",
            ],
            confusedWith: [
                { presetId: "infographic", discriminator: "a4poster = a printable page whose job is announcing or promoting. infographic = explaining data or a process visually, print or screen." },
            ],
        },
    },

    // ── INFOGRAPHIC ──
    {
        id: "infographic",
        label: "Infographic", labelIt: "Infografica", labelEn: "Infographic",
        hint: "Visualizzazione dati, icone, sequenze narrative — stile poster/manifesto ricco",
        icon: "BarChart3",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'masonry',
            printReady: false,
            systemPromptModule: `FORMATO OUTPUT — INFOGRAFICA (MULTI-VARIANT):

Una pagina ad alta densità visiva. I dati e i concetti parlano per gerarchia, icone e sequenza; il testo resta sintetico.

SCEGLI SEMPRE UN ARCHETIPO PRIMA DI DISEGNARE:
- EXPLAIN: chiarire un tema complesso con blocchi progressivi.
- COMPARE: confrontare opzioni, categorie, pro/contro o performance.
- PROCESS: spiegare fasi, timeline, roadmap o workflow.
- SNAPSHOT: mostrare KPI, ranking, metriche e insight in una pagina.

RILEVAMENTO SUB-TIPO — analizza il brief e scegli la struttura:

▶ A — INFOGRAFICA VERTICALE (default)
  Trigger: generico, "dati", "statistiche", "storytelling visivo", "panoramica"
  Pagina verticale lunga. Sequenza narrativa dall'alto verso il basso.
  STRUTTURA:
    TITOLO GRANDE (messaggio chiave, text-5xl font-black)
    → PROBLEMA (icona + 1 frase, bg-slate-800 text-white p-6)
    → DATI 1-2-3 (grid grid-cols-3: numero text-6xl font-black + label text-xs uppercase)
    → PROCESSO FLOW (step orizzontali: flex gap-4 items-center con frecce →)
    → RISULTATI (percentuale o stat in cerchio o badge prominente)
    → CONCLUSIONE + CTA (sezione finale con bottone o invito all'azione)
  TECNICHE:
    - Alternanza sezioni chiare/scure per ritmo visivo.
    - Ogni dato chiave: box colorato, cerchio, badge — MAI inline nel testo.
    - Max 30-40 parole per sezione.

▶ B — CARD GRID / ATTIVITÀ
  Trigger: "esercizi", "attività", "opzioni", "schede", "workshop", "scegli tra"
  Griglia di schede colorate. Ideale per workshop, menù di opzioni, confronto elementi.
  CONTAINER: grid grid-cols-2 gap-4 (eventuale card finale col-span-2).
  ANATOMIA CARD:
    Wrapper:      border-2 border-{color}-300 rounded-2xl p-5 flex flex-col bg-{color}-50/30
    Letter badge: div w-8 h-8 rounded-lg flex items-center justify-center font-black text-white bg-{color}-500
    Categoria:    span text-xs font-bold uppercase tracking-widest text-{color}-700 mt-2
    Domanda:      p text-sm font-bold italic text-slate-800 mt-1
    Descrizione:  p text-[11px] leading-relaxed text-slate-600 flex-grow mt-2
    Footer card:  div mt-auto pt-3 border-t border-{color}-100 text-[10px] italic text-slate-500
  SCHEMA COLORI (una palette distinta per card, in ordine):
    A → cyan / B → slate / C → red / D → indigo / E → yellow
  CARD COL-SPAN-2: contenuto interno a grid grid-cols-3 gap-6.

▶ C — TIMELINE / PROCESSO
  Trigger: "fasi", "step", "roadmap", "processo", "sequenza", "agenda", "tappe"
  STRUTTURA: header con titolo + contesto numerico | timeline grid | dettaglio fasi.
  TIMELINE: grid grid-cols-N gap-2 (N = numero di step).
    Cella normale: p-3 rounded-lg text-center border border-{color}-200 bg-{color}-50
    Cella ATTIVA: bg-{color}-600 text-white font-bold
    Contenuto: numero/icona (text-lg font-bold) + etichetta breve (text-[10px] mt-1)
  DETTAGLIO FASE ATTIVA: card con titolo, obiettivo, materiali, durata.

▶ D — DASHBOARD DATI
  Trigger: "KPI", "metriche", "statistiche", "performance", "dashboard", "numeri chiave"
  STRUTTURA: riga KPI | area grafici | tabella sintetica.
  KPI CARD (grid grid-cols-3 o 4):
    span text-4xl font-black text-{color}-600 (numero chiave)
    + p text-xs uppercase tracking-wide text-slate-500 (label)
    + span text-sm text-green-600 (variazione ↑)
  TABELLA: thead bg-slate-100, righe alternate bg-white/bg-slate-50 text-[11px].

TECNICHE COMUNI:
  BADGE LETTERA: div.w-8.h-8.rounded-lg.flex.items-center.justify-center.font-black.text-white.bg-{color}-500
  CALLOUT AVVISO: div.bg-yellow-50.p-4.rounded-xl.border.border-yellow-200
  SEZIONE SCURA: div.bg-slate-800.text-white.p-8
  DATO IN EVIDENZA: span.text-5xl.font-black.text-{color}-600

Pensa come un art director: impatto visivo → chiarezza → completezza.`,
        },
        defaultTags: {
            visualTags: ["visual:bold"],
            layoutTags: ["layout:full-bleed-images", "layout:dense-info"],
        },
        briefTemplate: "Infografica per {{projectName}}. Archetipo: [explain / compare / process / snapshot]. Messaggio principale: [...]. Dati o concetti chiave: [...]. Audience: [...]. Sequenza narrativa desiderata: [...]. Elementi obbligatori: [KPI, timeline, icone, confronto, callout, CTA].",
        styleTemplate: "Visual storytelling denso ma ordinato: gerarchia numerica, icone funzionali, callout, ritmo verticale e blocchi leggibili anche senza leggere tutto.",
        briefGuideQuestions: [
            "Qual è il dato o messaggio principale da comunicare?",
            "Hai dati numerici o statistiche da visualizzare?",
            "È una sequenza narrativa (processo/timeline) o una panoramica comparativa?",
            "Hai icone o visual di brand da incorporare?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: infographic, infografica, visual explainer, data storytelling, process or timeline visual",
                "the deliverable explains numbers, steps, comparisons, or a timeline through visual composition",
            ],
            negative: [
                "an interactive dashboard with filters over a real dataset (that is data-dashboard)",
            ],
            confusedWith: [
                { presetId: "data-dashboard", discriminator: "infographic is a fixed authored narrative. data-dashboard is an interactive analysis tool." },
            ],
        },
    },

    // ── VIDEOGAME EXPERIENCE ──
    {
        id: "videogame",
        label: "Videogame Experience", labelIt: "Videogioco", labelEn: "Videogame Experience",
        hint: "Qualsiasi gioco interattivo browser: arcade, platform, puzzle, action, avventura — con loop di gioco, HUD e meccaniche playable",
        icon: "Gamepad2",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            viewportModel: 'fullscreen_app',
            systemPromptModule: `FORMATO OUTPUT - VIDEOGAME EXPERIENCE:
Crea un prototipo giocabile browser-first con un loop completo. Non generare una landing sul gioco.
STRUTTURA OBBLIGATORIA:
1. START SCREEN: titolo, obiettivo, controlli, pulsante Play e fallback descrittivo.
2. GAME AREA: area di gioco dimensionata, visibile e stabile, adatta a desktop e touch.
3. CORE LOOP: azione ripetibile in 5-15 secondi (evita, raccogli, risolvi, colpisci, abbina).
4. HUD: score, vite/energia, timer/progresso, livello o obiettivo corrente.
5. FEEDBACK: premio, errore, collisione, progresso, game over e restart immediato.
6. COMPLETAMENTO: vittoria, sconfitta o high-score con riepilogo.
REGOLE DI DESIGN:
- Preferisci meccaniche semplici ma finite a sistemi ambiziosi incompleti.
- Lo stato del gioco resta in memoria; i progressi da conservare passano solo da AndyArcade.save/load (vedi ARCADE SDK).
- I controlli devono essere spiegati nel gioco e funzionare con la tastiera; il touch lo fornisce la piattaforma con AndyArcade.configure (vedi ARCADE SDK), non disegnarlo tu.
- Se usi canvas o engine, rispetta le regole globali di container del prompt base.
${ARCADE_PLAYABILITY_MODULE}`,
        },
        defaultTags: {
            visualTags: ["visual:futuristic"],
            featureTags: [],
            toneTags: ["tone:playful-irreverent"],
        },
        briefTemplate: "Videogioco browser-first per {{projectName}}. Genere: [arcade / puzzle / action / educational / skill]. Core loop: [...]. Obiettivo del giocatore: [...]. Azioni disponibili: [...]. Condizione di vittoria/sconfitta: [...]. Target device: [desktop, mobile, entrambi]. Mood/ambientazione: [...].",
        styleTemplate: "Gameplay leggibile: HUD chiaro, feedback immediati, controlli evidenti, loop breve, restart rapido e asset leggeri.",
        briefGuideQuestions: [
            "Qual è il core loop di gioco da ripetere in pochi secondi?",
            "Qual è la condizione di vittoria o il punteggio massimo desiderato?",
            "Il gioco è pensato per desktop, mobile o entrambi?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: game, videogame, arcade game, platformer, puzzle game, shooter, gioco, videogioco, giocabile",
                "concrete mechanics are described: score, points, lives, HUD, player character, enemies, obstacles, power-ups, collisions, win and lose states, game over, retry, levels as playable stages",
                "a control scheme is described: WASD, arrow keys, tap to jump, drag to aim, gamepad",
            ],
            negative: [
                "the only 'interactive' evidence is animation, motion, micro-interactions, kinetic type, parallax, scroll effects, hover effects, immersion, or an Awwwards-level ambition",
                "the request names a website, landing page, deck, poster, or form as the deliverable",
                "the word 'level', 'play', 'score' or 'controls' appears only inside a compound or an unrelated sense (\"Awwwards-level\", \"enterprise-level\", \"next-level design\", \"play the video\", \"score of clients\", \"controls the narrative\")",
            ],
            confusedWith: [
                { presetId: "website", discriminator: "A marketing site with heavy animation is still a website. Require STEP 2 mechanic evidence before choosing any game preset." },
                { presetId: "freerunner", discriminator: "videogame is the generic playable browser game. freerunner requires an explicit endless/infinite auto-running loop." },
                { presetId: "seriousgame", discriminator: "videogame plays for entertainment. seriousgame's PRIMARY declared goal is learning, training, or assessment." },
                { presetId: "game3d", discriminator: "videogame is 2D. game3d requires an explicit 3D world, WebGL, three.js, or 3D camera movement." },
            ],
        },
    },

    // ── FREE RUNNER ──
    {
        id: "freerunner",
        label: "Free Runner", labelIt: "Free Runner", labelEn: "Free Runner",
        hint: "Runner arcade con ostacoli, progressione e retry immediato",
        icon: "Zap",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            viewportModel: 'fullscreen_app',
            systemPromptModule: `FORMATO OUTPUT - FREE RUNNER:
Preset specialistico per endless runner; resta nascosto nel catalogo standard per ridurre ridondanza con Videogame Experience.
STRUTTURA OBBLIGATORIA:
1. Start screen con obiettivo, controlli e pulsante Play.
2. Personaggio o avatar che avanza automaticamente.
3. Azioni minime: salto, scivolata o cambio corsia.
4. Ostacoli leggibili, reward raccoglibili e incremento progressivo della difficolta.
5. HUD con distanza, score, velocita o combo.
6. Game over immediato con retry veloce e riepilogo high-score.
CRITERIO DI RIUSCITA:
- Il giocatore deve capire il loop entro 5 secondi.
- La difficolta cresce in modo percepibile ma non casuale.
- L'esperienza deve essere fluida, reattiva e giocabile senza asset pesanti.
${ARCADE_PLAYABILITY_MODULE}`,
        },
        defaultTags: {
            visualTags: ["visual:bold"],
            layoutTags: ["layout:hero-first"],
            toneTags: ["tone:playful-irreverent"],
        },
        briefTemplate: "Free runner per {{projectName}}. Ambientazione: [...]. Avatar/personaggio: [...]. Azioni disponibili: [salto, slide, corsia]. Ostacoli principali: [...]. Reward loop: [monete, combo, distanza, missioni]. Progressione difficolta: [...].",
        styleTemplate: "Arcade e leggibile: velocita percepita alta, ostacoli chiari, HUD minimale, feedback istantaneo e retry senza attrito.",
        briefGuideQuestions: [
            "Qual è l'ambientazione del percorso?",
            "Quali azioni può fare il personaggio oltre al salto?",
            "Vuoi missioni, monete o puro high-score?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: infinite runner, endless runner, runner infinito, corsa infinita, auto-runner",
                "continuous automatic forward movement with jump/slide, lanes, incoming obstacles, distance or coin score, and immediate retry",
            ],
            negative: [
                "a game with discrete authored levels, exploration, or a non-running core loop (that is videogame)",
            ],
            confusedWith: [
                { presetId: "videogame", discriminator: "freerunner requires the endless auto-running loop specifically. Any other playable request is videogame." },
            ],
        },
    },

    // ── SERIOUS GAME ──
    {
        id: "seriousgame",
        label: "Serious Game", labelIt: "Serious Game", labelEn: "Serious Game",
        hint: "Esperienza educativa o formativa con feedback e obiettivi",
        icon: "GraduationCap",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            viewportModel: 'fullscreen_app',
            systemPromptModule: `FORMATO OUTPUT - SERIOUS GAME:
Progetta un'esperienza educativa o formativa giocabile. L'apprendimento guida la meccanica.
STRUTTURA OBBLIGATORIA:
1. LEARNING OBJECTIVE: competenza, comportamento o concetto da apprendere.
2. SCENARIO: contesto realistico o simulato in cui l'utente deve decidere.
3. CHALLENGE LOOP: quiz, scelta a bivi, simulazione, task guidato o micro-missione.
4. FEEDBACK FORMATIVO: dopo ogni azione spiega perche e corretta/sbagliata e cosa migliorare.
5. PROGRESSO: punteggio, mastery, badge o completamento per obiettivi.
6. DEBRIEF FINALE: risultato, errori frequenti, consigli, prossimi passi.
CRITERIO DI RIUSCITA:
- La parte ludica deve rinforzare l'obiettivo didattico, non decorarlo.
- Ogni scelta deve avere conseguenze comprensibili.
- Evita punteggi senza spiegazione: il feedback e il vero valore del serious game.
${ARCADE_PLAYABILITY_MODULE}`,
        },
        defaultTags: {
            toneTags: ["tone:friendly-casual", "tone:technical-precise"],
            audienceTags: ["audience:young-adults"],
            sectorTags: ["sector:education"],
        },
        briefTemplate: "Serious game per {{projectName}}. Obiettivo formativo: [...]. Pubblico: [...]. Scenario/simulazione: [...]. Meccanica: [quiz, bivi, missione, simulazione, task]. Criteri di valutazione: [...]. Feedback desiderato: [...]. Debrief finale: [...].",
        styleTemplate: "Formativo e guidato: scenario chiaro, feedback esplicativo, progresso visibile, tono affidabile e interazioni semplici ma significative.",
        briefGuideQuestions: [
            "Quale competenza o messaggio deve apprendere l'utente?",
            "Come misuriamo progresso o completamento?",
            "Serve una simulazione, un quiz o una missione interattiva?",
        ],
        selectionSignals: {
            positive: [
                "a playable experience whose PRIMARY declared purpose is learning, training, assessment, onboarding, or awareness",
                "explicitly named: serious game, educational game, training simulation, gioco educativo, gioco formativo",
                "learning objectives, feedback on mistakes, or a score tied to competence are described",
            ],
            negative: [
                "an entertainment game that merely happens to be about an educational subject",
                "a course, a lesson page, or a slide deck with no gameplay (that is website, slideshow, or interactive-story)",
            ],
            confusedWith: [
                { presetId: "videogame", discriminator: "seriousgame requires learning/training as the stated primary goal, not a theme." },
            ],
        },
    },

    // ── 3D GAME ──
    {
        id: "game3d",
        label: "3D Game", labelIt: "Gioco 3D", labelEn: "3D Game",
        hint: "Scena interattiva pseudo-3D o 3D leggera per il web",
        icon: "Box",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            viewportModel: 'fullscreen_app',
            systemPromptModule: `FORMATO OUTPUT - 3D GAME / 3D SCENE:
Crea una scena 3D o pseudo-3D leggera e interattiva. Non promettere un gioco complesso se il brief non lo richiede.
STRUTTURA OBBLIGATORIA:
1. INTRO OVERLAY: titolo, obiettivo, controlli e stato iniziale.
2. SCENE ROOT: area 3D dimensionata, visibile e stabile.
3. CAMERA: punto di vista comprensibile, con movimento limitato o guidato.
4. OBJECTIVES: raccolta oggetti, esplorazione, target, percorso o interazione con hotspot.
5. STATE / HUD: progresso, oggetti, tempo, score o istruzioni contestuali.
6. COMPLETION: condizione di fine, riepilogo e restart/reset.
REGOLE:
- Usa geometrie semplici, luci leggibili e pochi asset per stabilita.
- Mantieni frame e interazioni fluidi anche su dispositivi medi.
- Se usi un engine 3D, rispetta le regole globali di container e dimensionamento.
- Aggiungi fallback testuale visibile per descrivere l'esperienza se il rendering non parte.
${ARCADE_PLAYABILITY_MODULE}`,
        },
        defaultTags: {
            visualTags: ["visual:futuristic"],
            toneTags: ["tone:playful-irreverent"],
        },
        briefTemplate: "Esperienza 3D browser-based per {{projectName}}. Tipo: [scena esplorabile / mini game / showroom / simulazione]. Obiettivo utente: [...]. Camera: [orbitale, prima persona, isometrica, guidata]. Oggetti/interazioni: [...]. Condizione di completamento: [...]. Mood: [...].",
        styleTemplate: "3D leggero e comprensibile: scena pulita, camera stabile, obiettivi visibili, pochi asset, feedback chiaro e performance fluida.",
        briefGuideQuestions: [
            "Qual è la meccanica 3D principale?",
            "Vuoi esplorazione, corsa, raccolta oggetti o shooting leggero?",
            "Quanto deve essere realistico vs stilizzato?",
        ],
        selectionSignals: {
            positive: [
                "an explicit 3D playable scene or world: WebGL, three.js, 3D, first-person or third-person movement, orbit/fly camera, spaceship or vehicle piloting, planets and space navigation",
                "STEP 2 mechanic evidence is present AND the world is explicitly three-dimensional",
            ],
            negative: [
                "3D-looking CSS effects, 3D transforms, or depth/parallax on a marketing page",
                "no mechanic evidence at all",
            ],
            confusedWith: [
                { presetId: "vr-aframe", discriminator: "game3d runs on a normal screen. vr-aframe requires an explicit headset/WebXR/A-Frame request." },
                { presetId: "website", discriminator: "A 3D hero or a WebGL background on a marketing site is a website, not game3d." },
            ],
        },
    },

    // ── VR A-FRAME ──
    {
        id: "vr-aframe",
        label: "VR A-Frame", labelIt: "VR Experience A-Frame", labelEn: "VR Experience A-Frame",
        hint: "Esperienza immersiva web VR pronta per A-Frame",
        icon: "Glasses",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'scroll',
            printReady: false,
            viewportModel: 'fullscreen_app',
            systemPromptModule: `FORMATO OUTPUT - VR EXPERIENCE A-FRAME:
Genera un'esperienza immersiva web VR con una scena precisa, non una generica pagina 3D.
STRUTTURA OBBLIGATORIA:
1. ENTRY OVERLAY: titolo, obiettivo, controlli, avviso desktop/mobile/VR.
2. A-SCENE: ambiente ordinato con camera, cursor/gaze o interazione equivalente.
3. POINTS OF INTEREST: 3-7 hotspot con label, contenuto o azione.
4. INTERACTION MODEL: gaze, click, prossimita, scelta, raccolta o navigazione.
5. GUIDED PATH: tour, showroom, exhibit, mini missione o installazione narrativa.
6. FALLBACK: istruzioni desktop/mobile e contenuto comprensibile anche senza headset.
CRITERIO DI RIUSCITA:
- L'utente deve capire dove guardare e cosa fare nei primi secondi.
- La scena deve avere profondita e orientamento spaziale, non solo oggetti sparsi.
- Usa pochi elementi ben etichettati invece di molti elementi decorativi.`,
        },
        defaultTags: {
            visualTags: ["visual:futuristic"],
            featureTags: [],
        },
        briefTemplate: "Esperienza VR A-Frame per {{projectName}}. Tipo: [tour, showroom, exhibit, training, mini missione]. Scenario immersivo: [...]. Hotspot/punti di interesse: [...]. Interazioni: [gaze, click, prossimita, scelta]. Utente finale/device: [...]. Obiettivo di completamento: [...].",
        styleTemplate: "Immersiva ma guidata: onboarding immediato, hotspot leggibili, profondita spaziale, pochi elementi chiari e fallback desktop/mobile.",
        briefGuideQuestions: [
            "Si tratta di un tour, un mini-game o uno showroom immersivo?",
            "Quali hotspot o interazioni devono essere presenti?",
            "Qual è il device target principale: desktop, mobile VR o visore?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: VR, virtual reality, WebXR, A-Frame, headset, Quest, room-scale, 6DoF, stereoscopic",
                "the deliverable is meant to be viewed through a headset",
            ],
            negative: [
                "the word \"immersive\" used as an adjective for a scrolling website, a video, or a brand experience — this is marketing vocabulary and never selects vr-aframe on its own",
            ],
            confusedWith: [
                { presetId: "website", discriminator: "\"immersive experience\" without an explicit headset/WebXR/A-Frame mention is a website." },
                { presetId: "game3d", discriminator: "vr-aframe requires the headset target. A 3D scene on a flat screen is game3d." },
            ],
        },
    },

    // ── INTERACTIVE STORY ──
    {
        id: "interactive-story",
        label: "Interactive Story", labelIt: "Storia interattiva", labelEn: "Interactive Story",
        hint: "Narrativa a scelte, scene e bivi con forte atmosfera",
        icon: "BookOpenText",
        outputSpec: {
            pageModel: 'single_page',
            sectionModel: 'paginated',
            printReady: false,
            viewportModel: 'fullscreen_app',
            systemPromptModule: `FORMATO OUTPUT - INTERACTIVE STORY:
Crea una narrativa a scelte giocabile, con stato e conseguenze. Non generare un racconto lineare mascherato da bottoni.
STRUTTURA OBBLIGATORIA:
1. INTRO: mondo, protagonista, posta in gioco e tono.
2. SCENE CARDS: scene brevi con testo leggibile, immagine/atmosfera e 2-4 scelte.
3. STATE: almeno una variabile visibile o implicita (energia, fiducia, risorse, reputazione, indizi).
4. CONSEQUENCES: ogni scelta modifica testo, stato, percorso o finale.
5. CHECKPOINTS: snodi narrativi che cambiano direzione o aumentano tensione.
6. ENDINGS: almeno 2 finali distinti o un finale con valutazione diversa.
CRITERIO DI RIUSCITA:
- Le scelte devono avere tradeoff reali, non sinonimi.
- Mantieni scene concise; il ritmo interattivo conta piu della prosa lunga.
- Mostra chiaramente l'effetto di una scelta senza rompere l'atmosfera.`,
        },
        defaultTags: {
            toneTags: ["tone:inspirational"],
            featureTags: [],
        },
        briefTemplate: "Storia interattiva per {{projectName}}. Genere/tono: [fantasy, sci-fi, noir, educational, horror leggero, brand story]. Ambientazione: [...]. Protagonista: [...]. Obiettivo narrativo: [...]. Variabili di stato: [...]. Scelte chiave: [...]. Finali desiderati: [...].",
        styleTemplate: "Narrativa atmosferica e leggibile: scene brevi, scelte con conseguenze, stato percepibile, transizioni morbide e finali distinti.",
        briefGuideQuestions: [
            "Qual è il tono della storia: fantasy, sci-fi, educational, horror leggero?",
            "Quali scelte cambiano davvero l'esito?",
            "Vuoi un finale unico o multipli finali?",
        ],
        selectionSignals: {
            positive: [
                "explicitly named: interactive story, branching narrative, choose-your-own-adventure, visual novel, storia interattiva, narrativa a bivi",
                "reader choices change the path, the state, or the ending; multiple endings are described",
            ],
            negative: [
                "linear storytelling, scrollytelling, or a narrative marketing page with no real choices",
            ],
            confusedWith: [
                { presetId: "website", discriminator: "\"Scroll storytelling\" and \"narrative experience\" on a marketing page are website. interactive-story requires real branching choices with consequences." },
                { presetId: "seriousgame", discriminator: "interactive-story's core is narrative branching. seriousgame's core is a learning objective with feedback." },
            ],
        },
    },
];

export const PRESET_CATALOG: ProjectPreset[] = RAW_PRESET_CATALOG
    .map(withPresetMeta)
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));

export const PRESET_MAP = new Map<string, ProjectPreset>(
    PRESET_CATALOG.map((p) => [p.id, p])
);

export const VALID_PRESET_IDS = new Set<string>(
    PRESET_CATALOG.map((p) => p.id)
);
