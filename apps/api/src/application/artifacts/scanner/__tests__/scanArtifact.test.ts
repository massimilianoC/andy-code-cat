import { describe, expect, it } from "vitest";
import { artifactProfileSchema } from "@andy-code-cat/contracts";
import { scanArtifact } from "../scanArtifact";
import { viewJsSource } from "../jsSource";

const doc = (body: string, head = "<link rel='stylesheet' href='style.css'>") =>
    `<!DOCTYPE html><html lang='it'><head><meta charset='utf-8'>${head}</head><body>${body}<script src='script.js'></script></body></html>`;

const codes = (profile: ReturnType<typeof scanArtifact>) =>
    Object.fromEntries(profile.diagnostics.map((d) => [`${d.code}:${d.severity}`, d.count]));

const contactManifest = {
    version: "service-manifest-v1",
    forms: [{ id: "contatti", steps: [{ fields: [{ id: "email" }, { id: "messaggio" }] }] }],
};

describe("viewJsSource", () => {
    it("blanks strings and drops comments, but keeps literals apart", () => {
        const view = viewJsSource("// localStorage here\nconst a = 'localStorage'; /* x */ const r = /a\\/b/g; x = y / 2;");
        expect(view.code).not.toContain("localStorage");
        expect(view.strings).toEqual(["localStorage"]);
        expect(view.stripped).toContain("'localStorage'");
        expect(view.commentBytes).toBeGreaterThan(0);
        expect(view.code).toContain("y / 2");
    });

    it("keeps template literal expressions out of the code view", () => {
        const view = viewJsSource("el.innerHTML = `<b>${window.localStorage}</b>`;");
        expect(view.code).not.toContain("localStorage");
    });
});

describe("scanArtifact — site", () => {
    it("profiles a clean single page with a managed form", () => {
        const profile = scanArtifact({
            html: doc("<header><a href='#contatti'>Contatti</a></header><section id='contatti'><h2>Scrivici</h2><div data-andy-form='contatti'></div></section>"),
            css: "body{margin:0}",
            js: "document.documentElement.classList.add('ready');",
            serviceManifest: contactManifest,
        });
        expect(artifactProfileSchema.parse(profile)).toEqual(profile);
        expect(profile.diagnostics).toEqual([]);
        expect(profile.score).toBe(100);
        expect(profile.forms).toEqual({ managed: 1, unmanaged: 0 });
        expect(profile.capabilities).toEqual(["forms"]);
        expect(profile.sdk).toEqual({ major: 1, globals: [] });
        expect(profile.arcade).toBeUndefined();
    });

    it("knows the legal links: no unknown marker, no dead link; an unknown section is an invalid value", () => {
        const profile = scanArtifact({
            html: doc("<footer><a data-andy-legal='privacy'>Privacy</a> <a data-andy-legal='cookie' href='#'>Cookie</a> <a data-andy-legal='ai'>AI</a></footer>"),
            css: "body{margin:0}",
            js: "",
        });
        expect(profile.diagnostics).toEqual([]);
        const wrong = codes(scanArtifact({ html: doc("<footer><a data-andy-legal='terms'>Termini</a></footer>"), css: "", js: "" }));
        expect(wrong["ANDY_MARKER_UNKNOWN:F"]).toBeUndefined();
        expect(wrong["ANDY_VALUE_INVALID:F"]).toBe(1);
    });

    it("finds the fake form, the storage use, dead links and an unresolved placeholder", () => {
        const profile = scanArtifact({
            html: doc("<a href='#'>Privacy</a><img src='asset://media/hero'><form><input type='email'><textarea></textarea><button>Invia</button></form>"),
            css: "",
            js: "document.querySelector('form').addEventListener('submit', e => { e.preventDefault(); localStorage.setItem('sent', '1'); });",
        });
        const found = codes(profile);
        expect(found["FORM_UNMANAGED:F"]).toBe(2); // the <form> and the submit listener
        expect(found["STORAGE_USED:F"]).toBe(1);
        expect(found["LINK_DEAD:W"]).toBe(1);
        expect(found["IMG_ALT_MISSING:W"]).toBe(1);
        expect(found["MEDIA_PLACEHOLDER_UNRESOLVED:F"]).toBe(1);
        expect(profile.forms).toEqual({ managed: 0, unmanaged: 1 });
        expect(profile.sdk).toBeNull();
        expect(profile.score).toBe(Math.max(0, 100 - 15 * 4 - 4 * 2));
    });

    it("counts loose controls outside a slot as an unmanaged form (snap:73a6af9b case)", () => {
        const profile = scanArtifact({ html: doc("<div><input type='text'><input type='email'></div>"), css: "", js: "" });
        expect(codes(profile)["FORM_UNMANAGED:F"]).toBe(1);
    });

    it("reports slot/manifest mismatches", () => {
        const profile = scanArtifact({
            html: doc("<div data-andy-form='altro'></div><div data-pf-form-id='altro'><p>x</p></div>"),
            css: "",
            js: "document.querySelector('[data-andy-form]');",
            serviceManifest: contactManifest,
        });
        const found = codes(profile);
        expect(found["FORM_SLOT_MISSING:F"]).toBe(1);
        expect(found["FORM_SLOT_ORPHAN:F"]).toBe(1);
        expect(found["FORM_SLOT_DUPLICATED:F"]).toBe(1);
        expect(found["FORM_SLOT_NOT_EMPTY:F"]).toBe(1);
        expect(found["FORM_SLOT_QUERIED:W"]).toBe(1);
    });

    it("flags delivery problems: inline script, style element, local file, foreign host, modules", () => {
        const profile = scanArtifact({
            html: `<!DOCTYPE html><html><head><style>p{}</style><script src='https://evil.example/x.js'></script></head><body onload='go()'><img src='foto.jpg' alt=''><script>go()</script><script src='script.js' defer></script></body></html>`,
            css: "p{color:red}",
            js: "import x from 'y';\nexport const a = 1;",
        });
        const found = codes(profile);
        expect(found["STRUCT_INLINE_SCRIPT:F"]).toBe(2);
        expect(found["STRUCT_STYLE_REF:F"]).toBe(1);
        expect(found["STRUCT_LOCAL_FILE:F"]).toBe(1);
        expect(found["STRUCT_EXTERNAL_HOST:F"]).toBe(1);
        expect(found["STRUCT_SCRIPT_REF:F"]).toBe(1);
        expect(found["STRUCT_MODULE:F"]).toBe(2);
    });

    it("tells pinned catalogue libraries from unpinned and unused ones", () => {
        const profile = scanArtifact({
            html: doc("<p>x</p>", "<link rel='stylesheet' href='style.css'><script src='https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js'></script><script src='https://cdn.jsdelivr.net/npm/swiper@11.0.0/swiper-bundle.min.js'></script>"),
            css: "p{}",
            js: "gsap.to('.x', {opacity: 1});",
        });
        const found = codes(profile);
        expect(found["STRUCT_LIB_UNPINNED:W"]).toBe(1);
        expect(found["STRUCT_LIB_UNUSED:W"]).toBe(1);
        expect(found["STRUCT_EXTERNAL_HOST:F"]).toBeUndefined();
    });

    it("detects content hidden by CSS and revealed only by a class JS adds", () => {
        const profile = scanArtifact({
            html: doc("<section class='reveal'>Ciao</section>"),
            css: ".reveal{opacity:0;transition:opacity .4s}.reveal.visible{opacity:1}",
            js: "document.querySelectorAll('.reveal').forEach(el => el.classList.add('visible'));",
        });
        expect(codes(profile)["REVEAL_JS_GATED:F"]).toBe(1);

        const scoped = scanArtifact({
            html: doc("<section class='reveal'>Ciao</section>"),
            css: "html[data-andy-js] .reveal{opacity:0}.reveal.visible{opacity:1}",
            js: "document.querySelectorAll('.reveal').forEach(el => el.classList.add('visible'));",
        });
        expect(codes(scoped)["REVEAL_JS_GATED:F"]).toBeUndefined();
    });

    it("ignores data-pf-id when measuring the HTML", () => {
        const plain = scanArtifact({ html: doc("<p>x</p>"), css: "p{}", js: "" });
        const tagged = scanArtifact({ html: doc("<p data-pf-id='pf-1'>x</p>"), css: "p{}", js: "" });
        expect(tagged.bytes.html).toBe(plain.bytes.html);
    });
});

describe("scanArtifact — pages and data (contract markers, PENDING P4a/D3b)", () => {
    it("validates pages, page links and hand-written routing", () => {
        const profile = scanArtifact({
            html: doc("<nav><a href='#/home'>Home</a><a href='#/servizi'>Servizi</a><a href='#/blog'>Blog</a></nav><main><section data-andy-page='home'></section><section data-andy-page='servizi'></section><section data-andy-page='Contatti'></section></main>"),
            css: "p{}",
            js: "window.addEventListener('hashchange', () => {});",
        });
        const found = codes(profile);
        expect(profile.pages).toBe(3);
        expect(profile.capabilities).toContain("site-pages");
        expect(found["SITE_PAGE_ID_INVALID:F"]).toBe(1);
        expect(found["SITE_LINK_UNKNOWN_PAGE:F"]).toBe(1);
        expect(found["SITE_PAGE_UNREACHABLE:W"]).toBe(1);
        expect(found["MIXED_ROUTING:F"]).toBe(1);
    });

    it("accepts a site written to the Andy.site contract as taught (ANDY_SITE_PROMPT_BLOCK)", () => {
        const profile = scanArtifact({
            html: doc("<header><button data-andy-menu-toggle aria-controls='site-menu'>Menu</button><nav id='site-menu'><a href='#/home'>Home</a><a href='#/servizi'>Servizi</a><a href='#/contatti'>Contatti</a></nav></header>"
                + "<main><section data-andy-page='home' data-andy-title='Home'><a data-andy-anchor id=\"/home\"></a><h1>Ciao</h1></section><section data-andy-page='servizi'><h2>Servizi</h2></section><section data-andy-page='contatti'><h2>Contatti</h2><div data-andy-form='contatti'></div></section></main>"),
            css: "@media (max-width: 700px){html[data-andy-js] #site-menu:not([data-andy-open]){display:none}} a[aria-current='page']{font-weight:700}",
            js: "",
            serviceManifest: contactManifest,
        });
        expect(profile.diagnostics).toEqual([]);
        expect(profile.capabilities).toEqual(expect.arrayContaining(["site-pages", "ui", "forms"]));
        expect(profile.pages).toBe(3);
    });

    it("refuses hidden pages in CSS, pages outside <main> and a menu toggle without its target", () => {
        const profile = scanArtifact({
            html: doc("<button data-andy-menu-toggle aria-controls='missing'>Menu</button><div><section data-andy-page='home' class='page'></section><section data-andy-page='info' class='page'></section></div><a href='#/info'>Info</a>"),
            css: ".page{display:none}",
            js: "",
        });
        const found = codes(profile);
        expect(found["MIXED_ROUTING:F"]).toBe(1);
        expect(found["SITE_PAGE_NESTED:F"]).toBe(1);
        expect(found["ANDY_VALUE_INVALID:F"]).toBe(1);
    });

    it("checks data lists against manifest v2 collections and their seed", () => {
        const manifest = {
            version: "service-manifest-v2",
            collections: [
                { id: "categorie", fields: [{ id: "label", type: "text", required: true, indexed: false }], seed: [{ key: "gite", label: "Gite" }] },
                {
                    id: "eventi",
                    fields: [
                        { id: "title", type: "text", required: true, indexed: false },
                        { id: "date", type: "date", required: true, indexed: true },
                        { id: "category", type: "ref", collection: "categorie", required: false, indexed: true },
                    ],
                    seed: [{ key: "a", title: "A", date: "2026-12-01", category: "gite" }, { key: "a", title: "B", date: "nope", category: "mare" }],
                },
            ],
        };
        const profile = scanArtifact({
            html: doc("<div data-andy-list='eventi' data-andy-sort='-title'><template><h3 data-andy-field='title'></h3><span data-andy-field='category.label'></span><b data-andy-field='price'></b></template></div><div data-andy-list='news'></div>"),
            css: "p{}",
            js: "",
            serviceManifest: manifest,
        });
        const found = codes(profile);
        expect(profile.capabilities).toContain("data-lists");
        expect(found["DATA_LIST_UNDECLARED:F"]).toBe(1);
        expect(found["DATA_NOT_INDEXED:F"]).toBe(1);
        expect(found["DATA_FIELD_UNKNOWN:F"]).toBe(1);
        expect(found["DATA_SEED_INVALID:F"]).toBe(3); // duplicate key, bad date, dangling ref
    });

    it("reads stored seeds in the pairs form of service-manifest-v2", () => {
        const pairs = (key: string, values: Record<string, unknown>) => ({ key, values: Object.entries(values).map(([field, value]) => ({ field, value })) });
        const manifest = {
            version: "service-manifest-v2",
            collections: [
                { id: "categorie", fields: [{ id: "label", type: "text", required: true, indexed: false }], seed: [pairs("gite", { label: "Gite" })] },
                {
                    id: "eventi",
                    fields: [{ id: "title", type: "text", required: true, indexed: false }, { id: "category", type: "ref", collection: "categorie", required: false, indexed: true }],
                    seed: [pairs("a", { title: "A", category: "gite" }), pairs("b", { title: "B", category: "mare" })],
                },
            ],
        };
        const profile = scanArtifact({ html: doc("<div data-andy-list='eventi'><template><h3 data-andy-field='title'></h3></template></div>"), css: "p{}", js: "", serviceManifest: manifest });
        expect(codes(profile)["DATA_SEED_INVALID:F"]).toBe(1); // only the dangling ref
    });

    it("rejects data-andy-* names outside the registry", () => {
        const profile = scanArtifact({ html: doc("<div data-andy-sticky></div><div data-andy-limit='99' data-andy-list='x'></div>"), css: "p{}", js: "" });
        const found = codes(profile);
        expect(found["ANDY_MARKER_UNKNOWN:F"]).toBe(1);
        expect(found["ANDY_VALUE_INVALID:F"]).toBe(1);
    });
});

describe("scanArtifact — Arcade", () => {
    const gameHtml = doc("<canvas id='game'></canvas><noscript>Serve JavaScript.</noscript>");

    it("profiles an SDK game that follows the contract", () => {
        const js = [
            "AndyArcade.configure({ touch: 'joystick', buttons: ['a', 'b'], orientation: 'landscape' });",
            "const ctx = document.getElementById('game').getContext('2d'); AndyArcade.fit(ctx.canvas);",
            "let score = 0; let paused = false; let acc = 0;",
            "AndyArcade.on('pause', () => { paused = true; }); AndyArcade.on('resume', () => { paused = false; });",
            "document.addEventListener('visibilitychange', () => { paused = document.hidden; });",
            "window.addEventListener('keydown', e => { if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyD','KeyW','KeyS','Space','Enter','KeyP'].includes(e.code)) e.preventDefault(); });",
            "function frame(t) { acc += 16; while (acc >= 16) { acc -= 16; } requestAnimationFrame(frame); }",
            "function gameOver() { AndyArcade.submitScore(score); AndyArcade.save('best', { score }).catch(() => {}); }",
        ].join("\n");
        const profile = scanArtifact({ html: gameHtml, css: "canvas{}", js, presetId: "videogame" });
        expect(profile.diagnostics).toEqual([]);
        expect(profile.arcade).toEqual({ touch: "joystick", usesLoop: false });
        expect(profile.capabilities).toEqual(expect.arrayContaining(["arcade", "leaderboard", "saves"]));
        expect(profile.sdk).toEqual({ major: 1, globals: ["AndyArcade"] });
    });

    it("flags a classic game with its own touch controls, audio files and page chrome", () => {
        const profile = scanArtifact({
            html: doc("<nav><a href='/'>Home</a></nav><canvas></canvas><div class='dpad'></div><audio src='beep.mp3'></audio>"),
            css: "canvas{}",
            js: "canvas.addEventListener('touchstart', go); const s = new Audio('hit.wav'); navigator.getGamepads(); let score = 0;",
            presetId: "videogame",
        });
        const found = codes(profile);
        expect(found["ARCADE_CONFIGURE_MISSING:F"]).toBe(1);
        expect(found["TOUCH_CONTROLS_CUSTOM:F"]).toBe(2);
        expect(found["AUDIO_FILE_USED:F"]).toBe(3);
        expect(found["GAMEPAD_API_USED:F"]).toBe(1);
        expect(found["ARCADE_PAGE_CHROME:F"]).toBe(2);
        expect(found["ARCADE_SCORE_SUBMIT:W"]).toBe(1);
        expect(found["ARCADE_NOSCRIPT_MISSING:I"]).toBe(1);
        expect(profile.sdk).toBeNull();
    });

    it("rejects invalid configure values and an uncaught save", () => {
        const profile = scanArtifact({
            html: gameHtml,
            css: "canvas{}",
            js: "AndyArcade.configure({ touch: 'wheel', buttons: ['z'] }); AndyArcade.save('k', 1);",
        });
        const found = codes(profile);
        expect(found["ARCADE_CONFIG_INVALID:F"]).toBe(2);
        expect(found["ARCADE_SAVE_NO_CATCH:W"]).toBe(1);
    });

    it("rejects two engines and p5", () => {
        const profile = scanArtifact({
            html: doc("<div id='g'></div>", "<link rel='stylesheet' href='style.css'><script src='https://cdn.jsdelivr.net/npm/phaser@3.90.0/dist/phaser.min.js'></script><script src='https://cdn.jsdelivr.net/npm/p5@2.3.0/lib/p5.min.js'></script>"),
            css: "div{}",
            js: "AndyArcade.configure({ touch: 'tap' }); new Phaser.Game({}); function setup(){}",
        });
        const found = codes(profile);
        expect(found["ENGINE_INVALID:F"]).toBe(1);
        expect(found["ENGINE_NO_GUARD:W"]).toBeGreaterThanOrEqual(1);
    });
});

describe("scanArtifact — stored profile shape", () => {
    it("caps the diagnostics list but keeps exact counts and score", () => {
        const many = Array.from({ length: 30 }, (_, i) => `<a href='#missing-${i}'>x</a><div data-andy-x${i}></div>`).join("");
        const profile = scanArtifact({ html: doc(`${many}<form></form><img src='https://picsum.photos/seed/a/10/10'>`), css: "p{}", js: "localStorage.x=1" });
        expect(profile.diagnostics.length).toBeLessThanOrEqual(20);
        expect(profile.counts.fail).toBeGreaterThan(60);
        expect(profile.score).toBe(0);
        expect(() => artifactProfileSchema.parse(profile)).not.toThrow();
    });
});
