/**
 * Visitor accessibility companion (docs/specs/ACCESSIBILITY_LAYER_SPEC.md §3): the `a11y` module
 * of the platform runtime. Never picked from the document: publish and the ZIP force it when the
 * superadmin offers the companion and the owner turned it on; never in previews or the Arcade.
 *
 * A deliberately small set of the adjustments offered by accessibility widgets: text size,
 * dark or light contrast, text spacing (WCAG 1.4.12 values), a readable system font, stop
 * animations, highlight links, reset. The visitor's choices stay in this browser (localStorage,
 * no identifier, nothing sent anywhere). The panel lives in a shadow root, so neither the page's
 * styles nor the adjustments reach it.
 *
 * Written for Andy Code Cat. Feature set inspired by Sienna Accessibility Widget 2.1.0 (Benny Luk,
 * MIT) and accessible-web-widget (Frederico, MIT); no code taken from either.
 *
 * Body of a `(core, Andy)` module function (see andyRuntimeModules.ts): ES5, no template literals.
 */

/** localStorage key of the visitor's choices; bump the suffix if their shape changes. */
export const ANDY_A11Y_STORAGE_KEY = "andy-a11y-v1";

/** Text size steps, as multipliers of the page's own sizes. */
export const ANDY_A11Y_TEXT_SCALES = [1, 1.15, 1.3, 1.5] as const;

export const ANDY_A11Y_SOURCE = String.raw`
var KEY = "${ANDY_A11Y_STORAGE_KEY}";
var SCALES = [${ANDY_A11Y_TEXT_SCALES.join(", ")}];
var HOST_ID = "andy-a11y";
var TEXT = "p,li,dt,dd,blockquote,figcaption,h1,h2,h3,h4,h5,h6,a,span,label,button,input,select,textarea,td,th,caption,small,strong,em,b,legend,summary,div";
var NOT_US = ":not(#" + HOST_ID + ")";
var NOT_MEDIA = ":not(img):not(video):not(canvas):not(svg):not(path):not(picture):not(iframe)";
var NOT_ICON = ":not(i):not([class*=icon]):not([class*=fa-]):not(.material-icons):not(.material-symbols-outlined)";
var L = {
  it: { open: "Opzioni di accessibilità", title: "Accessibilità", close: "Chiudi", size: "Dimensione del testo", smaller: "Riduci il testo", larger: "Ingrandisci il testo",
    dark: "Contrasto scuro", light: "Contrasto chiaro", spacing: "Spaziatura del testo", font: "Font leggibile", motion: "Ferma le animazioni", links: "Evidenzia i link", reset: "Ripristina" },
  en: { open: "Accessibility options", title: "Accessibility", close: "Close", size: "Text size", smaller: "Smaller text", larger: "Larger text",
    dark: "Dark contrast", light: "Light contrast", spacing: "Text spacing", font: "Readable font", motion: "Stop animations", links: "Highlight links", reset: "Reset" }
};
var lang = String(document.documentElement.getAttribute("lang") || navigator.language || "en").slice(0, 2).toLowerCase();
var t = L[lang] || L.en;
var FLAGS = ["spacing", "font", "motion", "links"];

function initial() { return { size: 0, contrast: "", spacing: false, font: false, motion: false, links: false }; }
function load() {
  var s = initial();
  try {
    var raw = JSON.parse(window.localStorage.getItem(KEY) || "{}") || {};
    if (typeof raw.size === "number" && raw.size >= 0 && raw.size < SCALES.length) s.size = Math.floor(raw.size);
    if (raw.contrast === "dark" || raw.contrast === "light") s.contrast = raw.contrast;
    for (var i = 0; i < FLAGS.length; i++) s[FLAGS[i]] = raw[FLAGS[i]] === true;
  } catch (e) {}
  return s;
}
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
var state = load();

function css() {
  var all = "body *" + NOT_US;
  var out = ["@media print { #" + HOST_ID + " { display: none !important; } }"];
  if (state.contrast) {
    var dark = state.contrast === "dark";
    var bg = dark ? "#000" : "#fff", fg = dark ? "#fff" : "#000", link = dark ? "#ffeb3b" : "#0000c8";
    out.push("html, body { background: " + bg + " !important; color: " + fg + " !important; }");
    out.push(all + NOT_MEDIA + " { background-color: " + bg + " !important; background-image: none !important; color: " + fg + " !important; border-color: " + fg + " !important; text-shadow: none !important; box-shadow: none !important; }");
    // The id twice outranks the rule above (one id, many types), whatever its length.
    out.push("body a" + NOT_US + NOT_US + ", body a" + NOT_US + NOT_US + " * { color: " + link + " !important; text-decoration: underline !important; }");
    out.push("body svg" + NOT_US + " { fill: currentColor; }");
  }
  if (state.spacing) {
    out.push(all + " { line-height: 1.8 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }");
    out.push("body p" + NOT_US + " { margin-bottom: 2em !important; }");
  }
  if (state.font) out.push(all + NOT_ICON + " { font-family: Verdana, Tahoma, 'Segoe UI', Arial, sans-serif !important; }");
  if (state.motion) {
    out.push("html { scroll-behavior: auto !important; }");
    out.push(all + ", " + all + "::before, " + all + "::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; animation-delay: 0s !important; transition-duration: 0.001ms !important; transition-delay: 0s !important; scroll-behavior: auto !important; }");
  }
  if (state.links) out.push("body a" + NOT_US + " { text-decoration: underline !important; text-underline-offset: 0.2em; outline: 2px solid currentColor !important; outline-offset: 2px !important; }");
  return out.join("\n");
}

var original = typeof WeakMap === "function" ? new WeakMap() : null;
function scaleText() {
  if (!original || !document.body) return;
  var scale = SCALES[state.size] || 1;
  var nodes = document.body.querySelectorAll(TEXT);
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    if (el.id === HOST_ID) continue;
    var saved = original.get(el);
    if (!saved) {
      if (scale === 1) continue;
      var px = parseFloat(window.getComputedStyle(el).fontSize);
      if (!(px > 0)) continue;
      saved = { px: px, inline: el.style.fontSize };
      original.set(el, saved);
    }
    if (scale === 1) el.style.fontSize = saved.inline;
    else el.style.setProperty("font-size", (Math.round(saved.px * scale * 100) / 100) + "px", "important");
  }
}

function pauseMedia() {
  var media = document.querySelectorAll("video, audio");
  for (var i = 0; i < media.length; i++) {
    try { media[i].removeAttribute("autoplay"); if (!media[i].paused) media[i].pause(); } catch (e) {}
  }
}

var pageStyle = null;
var ui = null;
function apply() {
  if (!pageStyle) {
    pageStyle = document.createElement("style");
    pageStyle.setAttribute("data-andy-a11y", "");
    (document.head || document.documentElement).appendChild(pageStyle);
  }
  pageStyle.textContent = css();
  scaleText();
  if (state.motion) pauseMedia();
  if (ui) ui.sync();
}

var ICON = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><circle cx="12" cy="4" r="2" fill="currentColor"/><path d="M4 8.5l8 1.5 8-1.5M12 10v5m0 0l-3.5 6.5M12 15l3.5 6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var STYLE = [
  ":host { all: initial; }",
  "* { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; }",
  ".fab { position: fixed; left: 16px; bottom: 16px; z-index: 2147483000; width: 52px; height: 52px; border-radius: 50%; border: 2px solid #fff; background: #1d4ed8; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 8px rgba(0,0,0,.35); padding: 0; }",
  ".panel { position: fixed; left: 16px; bottom: 80px; z-index: 2147483000; width: min(320px, calc(100vw - 32px)); max-height: calc(100vh - 100px); overflow: auto; background: #fff; color: #111; border: 2px solid #111; border-radius: 12px; padding: 16px; box-shadow: 0 8px 24px rgba(0,0,0,.35); font-size: 16px; line-height: 1.4; }",
  ".panel[hidden] { display: none; }",
  ".head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }",
  "h2 { margin: 0; font-size: 18px; font-weight: 700; }",
  "button { font-size: 15px; min-height: 44px; border-radius: 8px; border: 2px solid #333; background: #fff; color: #111; cursor: pointer; padding: 8px 10px; }",
  "button:disabled { opacity: .45; cursor: default; }",
  "button:focus-visible, .fab:focus-visible { outline: 3px solid #f59e0b; outline-offset: 2px; }",
  ".x { min-width: 44px; font-size: 20px; line-height: 1; }",
  ".size { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }",
  ".size span { flex: 1; } .size output { min-width: 3.5em; text-align: center; font-weight: 700; }",
  ".size button { min-width: 48px; font-weight: 700; }",
  ".grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }",
  ".grid button[aria-pressed=true] { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }",
  ".grid button[aria-pressed=true]::before { content: '\\2713  '; }",
  ".reset { width: 100%; margin-top: 12px; }",
  "@media (prefers-reduced-motion: no-preference) { .fab { transition: transform .15s; } .fab:hover { transform: scale(1.06); } }",
  "@media print { :host { display: none; } }"
].join("\n");

function el(tag, attrs, text) {
  var node = document.createElement(tag);
  for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, attrs[k]);
  if (text != null) node.textContent = text;
  return node;
}

function build() {
  if (document.getElementById(HOST_ID) || !document.body || !document.body.attachShadow) return null;
  var host = el("div", { id: HOST_ID });
  var root = host.attachShadow({ mode: "open" });
  root.appendChild(el("style", {}, STYLE));
  var fab = el("button", { "class": "fab", type: "button", "aria-label": t.open, "aria-expanded": "false", "aria-controls": "andy-a11y-panel" });
  fab.innerHTML = ICON;
  var panel = el("div", { "class": "panel", id: "andy-a11y-panel", role: "dialog", "aria-labelledby": "andy-a11y-title", hidden: "" });
  var head = el("div", { "class": "head" });
  head.appendChild(el("h2", { id: "andy-a11y-title" }, t.title));
  var close = el("button", { "class": "x", type: "button", "aria-label": t.close }, "×");
  head.appendChild(close);
  panel.appendChild(head);

  var size = el("div", { "class": "size", role: "group", "aria-label": t.size });
  size.appendChild(el("span", {}, t.size));
  var smaller = el("button", { type: "button", "aria-label": t.smaller }, "A−");
  var level = el("output", { "aria-live": "polite" });
  var larger = el("button", { type: "button", "aria-label": t.larger }, "A+");
  size.appendChild(smaller); size.appendChild(level); size.appendChild(larger);
  panel.appendChild(size);

  var grid = el("div", { "class": "grid" });
  var toggles = {};
  var keys = ["dark", "light", "spacing", "font", "motion", "links"];
  for (var i = 0; i < keys.length; i++) {
    toggles[keys[i]] = el("button", { type: "button", "aria-pressed": "false", "data-key": keys[i] }, t[keys[i]]);
    grid.appendChild(toggles[keys[i]]);
  }
  panel.appendChild(grid);
  var reset = el("button", { "class": "reset", type: "button" }, t.reset);
  panel.appendChild(reset);
  root.appendChild(fab);
  root.appendChild(panel);
  document.body.appendChild(host);

  function setOpen(open, focusFab) {
    if (open) panel.removeAttribute("hidden"); else panel.setAttribute("hidden", "");
    fab.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) close.focus(); else if (focusFab) fab.focus();
  }
  function change() { save(); apply(); }
  fab.addEventListener("click", function () { setOpen(panel.hasAttribute("hidden"), false); });
  close.addEventListener("click", function () { setOpen(false, true); });
  root.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hasAttribute("hidden")) { e.stopPropagation(); setOpen(false, true); } });
  document.addEventListener("click", function (e) { if (!panel.hasAttribute("hidden") && e.target !== host && !host.contains(e.target)) setOpen(false, false); });
  smaller.addEventListener("click", function () { if (state.size > 0) { state.size--; change(); } });
  larger.addEventListener("click", function () { if (state.size < SCALES.length - 1) { state.size++; change(); } });
  grid.addEventListener("click", function (e) {
    var key = e.target && e.target.getAttribute ? e.target.getAttribute("data-key") : null;
    if (!key) return;
    if (key === "dark" || key === "light") state.contrast = state.contrast === key ? "" : key;
    else state[key] = !state[key];
    change();
  });
  reset.addEventListener("click", function () { state = initial(); change(); });

  return {
    sync: function () {
      level.textContent = Math.round((SCALES[state.size] || 1) * 100) + "%";
      smaller.disabled = state.size === 0;
      larger.disabled = state.size === SCALES.length - 1;
      toggles.dark.setAttribute("aria-pressed", state.contrast === "dark" ? "true" : "false");
      toggles.light.setAttribute("aria-pressed", state.contrast === "light" ? "true" : "false");
      for (var j = 0; j < FLAGS.length; j++) toggles[FLAGS[j]].setAttribute("aria-pressed", state[FLAGS[j]] ? "true" : "false");
    }
  };
}

core.registerModule({
  mount: function () {
    ui = build();
    apply();
    // Multi-page sites show pages without reloading: size the text of the page just shown.
    document.addEventListener("andy:site-page", function () { if (state.size) scaleText(); });
  }
});
`;
