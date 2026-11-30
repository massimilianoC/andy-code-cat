/**
 * `Andy.site` — pages in one document (docs/specs/ANDY_RUNTIME.md §7, contract (a) of
 * docs/research/PROMPT_PIPELINE_AND_CONTRACTS_REVIEW_2026-11-30.md §7).
 *
 * The model writes sections and links; the platform shows one page at a time:
 *
 *   <section data-andy-page='servizi' data-andy-title='Servizi'>…</section>   a page
 *   <a href='#/servizi'>Servizi</a>                                           a link to it
 *   <button data-andy-menu-toggle aria-controls='site-menu'>                  the mobile menu
 *
 * Without JavaScript every page stays visible, one under the other, and `#/id` links still land on
 * their page through an anchor the platform inserts at delivery (`addSitePageAnchors`), never
 * stored in a version. The markers, the prompt lines and the runtime come from this one file.
 */
/** A page id: lowercase words joined by single hyphens, at most 32 characters. */
export const ANDY_SITE_PAGE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ANDY_SITE_PAGE_ID_MAX = 32;
export const ANDY_SITE_MAX_PAGES = 12;
/** Fired on `document` after every page change: `{ id, from }`. */
export const ANDY_SITE_PAGE_EVENT = "andy:site-page";

/** Markers that put the `site` module in the plan. */
export const ANDY_SITE_ACTIVATION = /\bdata-andy-(?:page|menu-toggle)\b/;

/**
 * Prompt lines, appended to Layer B when the preset's `pageModel` is `multi_page`
 * (`buildPresetLayerFromPreset`). Kept short: what to write, and what the platform already does.
 */
export const ANDY_SITE_PROMPT_BLOCK = [
    "## PAGES (platform contract)",
    "PAGES: each page is <section data-andy-page='id' data-andy-title='Title'>, all inside <main>; the first is the home page. Ids are lowercase words joined by hyphens. Link pages with <a href='#/id'>. Header, menu and footer stay outside the pages. The platform shows one page at a time and handles title, focus, back/forward and the active link (style a[aria-current='page']): write no routing, no show/hide code, and never hide a page in CSS.",
    "MOBILE MENU: <button data-andy-menu-toggle aria-controls='site-menu'> and <nav id='site-menu'>. The platform opens and closes it. Hide the closed menu only with html[data-andy-js] #site-menu:not([data-andy-open]) inside the mobile media query; write no menu JavaScript.",
].join("\n");

const PAGE_OPEN_TAG = /<([a-zA-Z][a-zA-Z0-9-]*)(\s[^>]*?\bdata-andy-page\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))[^>]*)>/g;
const PAGE_ANCHOR = /<a data-andy-anchor id="\/[a-z0-9-]{1,32}"><\/a>/g;

function validPageId(id: string): boolean {
    return id.length <= ANDY_SITE_PAGE_ID_MAX && ANDY_SITE_PAGE_ID_PATTERN.test(id);
}

/**
 * Inserts `<a data-andy-anchor id="/{id}"></a>` as the first child of every page element, so a
 * `#/id` link scrolls to its page when scripts are off. A delivery step like form compilation:
 * `stripSitePageAnchors` removes exactly what it added. Markers with an invalid id get no anchor.
 */
export function addSitePageAnchors(html: string): string {
    return html.replace(PAGE_OPEN_TAG, (tag, _name: string, _attrs: string, dq?: string, sq?: string, bare?: string) => {
        const id = (dq ?? sq ?? bare ?? "").trim();
        return validPageId(id) ? `${tag}<a data-andy-anchor id="/${id}"></a>` : tag;
    });
}

export function stripSitePageAnchors(html: string): string {
    return html.replace(PAGE_ANCHOR, "");
}

/** Browser source of the `site` module: the body of a `(core, Andy)` function. */
export const ANDY_SITE_SOURCE = String.raw`
var PAGE_ID = ${ANDY_SITE_PAGE_ID_PATTERN.toString()};
var ROUTE = /^#\/([a-z0-9-]+)(?:\/([A-Za-z0-9_-]{1,64}))?$/;
var root = document.documentElement;
root.setAttribute("data-andy-js", "");
var css = "[data-andy-page][hidden]{display:none!important}" +
  "html[data-andy-js]:not([data-andy-site-ready]) [data-andy-page]{visibility:hidden}" +
  "[data-andy-notice]{margin:0 0 1em;padding:.75em 1em;border:1px solid currentColor}";
try {
  var style = document.createElement("style");
  style.setAttribute("data-andy-site", "");
  style.textContent = css;
  (document.head || root).appendChild(style);
} catch (e) {}
var NOT_FOUND = String(root.lang || "it").toLowerCase().indexOf("it") === 0 ? "Pagina non trovata." : "Page not found.";
var pages = [];
var byId = {};
var current = null;
var siteTitle = "";
var notice = null;
var listeners = [];
var toggles = [];

function heading(el) { return el.querySelector("h1, h2"); }
function titleOf(el, id) {
  var own = el.getAttribute("data-andy-title");
  if (own && own.trim()) return own.trim().slice(0, 80);
  var h = heading(el);
  var text = h ? String(h.textContent || "").replace(/\s+/g, " ").trim() : "";
  return text ? text.slice(0, 80) : id;
}
function collect() {
  var nodes = document.querySelectorAll("[data-andy-page]");
  var parent = null;
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    var id = String(el.getAttribute("data-andy-page") || "").trim();
    var nested = el.parentElement && el.parentElement.closest("[data-andy-page]");
    var ok = id.length <= ${ANDY_SITE_PAGE_ID_MAX} && PAGE_ID.test(id) && !byId[id] && !nested &&
      (parent === null || el.parentElement === parent) && pages.length < ${ANDY_SITE_MAX_PAGES};
    if (!ok) { core.refuse("site", "page", "SITE_PAGE_INVALID"); continue; }
    if (parent === null) parent = el.parentElement;
    var page = { id: id, el: el, title: titleOf(el, id) };
    pages.push(page);
    byId[id] = page;
  }
}
function pageOf(node) {
  var el = node && node.closest ? node.closest("[data-andy-page]") : null;
  while (el) {
    var id = el.getAttribute("data-andy-page");
    if (byId[id] && byId[id].el === el) return byId[id];
    el = el.parentElement ? el.parentElement.closest("[data-andy-page]") : null;
  }
  return null;
}
function linkTarget(a) {
  var m = ROUTE.exec(a.getAttribute("href") || "");
  return m ? m[1] : null;
}
function updateLinks() {
  var links = document.querySelectorAll("a[href^='#/']");
  for (var i = 0; i < links.length; i++) {
    if (current && linkTarget(links[i]) === current) links[i].setAttribute("aria-current", "page");
    else if (links[i].getAttribute("aria-current") === "page") links[i].removeAttribute("aria-current");
  }
}
function controlled(button) {
  var id = button.getAttribute("aria-controls");
  return id ? document.getElementById(id) : null;
}
function setOpen(button, open) {
  var target = controlled(button);
  if (!target) return;
  button.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) target.setAttribute("data-andy-open", "");
  else target.removeAttribute("data-andy-open");
}
function closeMenus() {
  for (var i = 0; i < toggles.length; i++) {
    if (toggles[i].getAttribute("aria-expanded") === "true") setOpen(toggles[i], false);
  }
}
function clearNotice() {
  if (notice && notice.parentNode) notice.parentNode.removeChild(notice);
  notice = null;
}
function rewriteHash(id) {
  // Never a relative location.replace: in a srcdoc frame it would resolve against the parent.
  try { history.replaceState(history.state, "", location.href.split("#")[0] + "#/" + id); }
  catch (e) { location.hash = "#/" + id; }
}
function show(id, options) {
  var page = byId[id];
  var from = current;
  for (var i = 0; i < pages.length; i++) {
    if (pages[i] === page) pages[i].el.removeAttribute("hidden");
    else pages[i].el.setAttribute("hidden", "");
  }
  current = id;
  if (!options.keepNotice) clearNotice();
  updateLinks();
  closeMenus();
  document.title = siteTitle && page.title !== siteTitle ? page.title + " — " + siteTitle : page.title || siteTitle;
  if (options.focus) {
    var h = heading(page.el);
    if (h) {
      if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
      try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); }
    }
  }
  if (options.scrollTo) options.scrollTo.scrollIntoView();
  else if (options.scrollTop) window.scrollTo(0, 0);
  if (from !== id) {
    core.emit("${ANDY_SITE_PAGE_EVENT}", { id: id, from: from }, false);
    for (var j = 0; j < listeners.length; j++) {
      try { listeners[j]({ id: id, from: from }); } catch (e) { setTimeout(function (err) { return function () { throw err; }; }(e)); }
    }
  }
}
function route(first) {
  var home = pages[0].id;
  var hash = location.hash;
  var moved = { focus: !first, scrollTop: !first };
  if (!hash || hash === "#") { show(home, moved); return; }
  if (hash.indexOf("#/") === 0) {
    var m = ROUTE.exec(hash);
    if (m && byId[m[1]]) { show(m[1], moved); return; }
    // State first, then the refusal: a listener of andy:refused sees the page and hash kept.
    var keep = current || home;
    rewriteHash(keep);
    if (first) {
      show(keep, { keepNotice: true });
      notice = document.createElement("p");
      notice.setAttribute("role", "status");
      notice.setAttribute("data-andy-notice", "");
      notice.textContent = NOT_FOUND;
      byId[keep].el.insertBefore(notice, byId[keep].el.firstChild);
    }
    core.refuse("site", "go", "SITE_PAGE_NOT_FOUND");
    return;
  }
  var target = null;
  try { target = document.getElementById(decodeURIComponent(hash.slice(1))); } catch (e) { target = null; }
  var owner = target ? pageOf(target) : null;
  if (owner && (first || owner.id !== current)) { show(owner.id, { scrollTo: target }); return; }
  if (first) show(home, {});
}

core.registerModule({
  id: "site",
  mount: function () {
    try {
      siteTitle = String(document.title || "").trim();
      var buttons = document.querySelectorAll("button[data-andy-menu-toggle]");
      for (var i = 0; i < buttons.length; i++) {
        var button = buttons[i];
        if (!controlled(button)) { core.refuse("site", "menu", "SITE_MENU_INVALID"); continue; }
        toggles.push(button);
        setOpen(button, false);
        button.addEventListener("click", function (event) {
          var b = event.currentTarget;
          setOpen(b, b.getAttribute("aria-expanded") !== "true");
        });
      }
      document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        for (var k = 0; k < toggles.length; k++) {
          if (toggles[k].getAttribute("aria-expanded") === "true") { setOpen(toggles[k], false); toggles[k].focus(); }
        }
      });
      document.addEventListener("click", function (event) {
        var link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
        if (!link) return;
        for (var k = 0; k < toggles.length; k++) {
          var menu = controlled(toggles[k]);
          if (menu && menu.contains(link)) setOpen(toggles[k], false);
        }
        // Fragment links go through location.hash: in a srcdoc frame (the workspace preview) the
        // browser would resolve "#/id" against the parent page and navigate the frame away.
        var href = link.getAttribute("href") || "";
        if (pages.length === 0 || href.length < 2 || href.charAt(0) !== "#" || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (link.target && link.target !== "_self")) return;
        event.preventDefault();
        if (location.hash !== href) { location.hash = href; return; }
        if (href.indexOf("#/") === 0) return;
        var again = null;
        try { again = document.getElementById(decodeURIComponent(href.slice(1))); } catch (e) { again = null; }
        if (again) again.scrollIntoView();
      });
      collect();
      if (pages.length > 0) {
        window.addEventListener("hashchange", function () { route(false); });
        route(true);
      }
    } finally {
      root.setAttribute("data-andy-site-ready", "");
    }
  },
});

core.expose("site", Object.freeze({
  go: function (id) {
    if (typeof id !== "string" || !byId[id]) { core.refuse("site", "go", "SITE_PAGE_NOT_FOUND"); return false; }
    if (location.hash !== "#/" + id) location.hash = "#/" + id;
    return true;
  },
  current: function () { return current; },
  pages: function () { return pages.map(function (p) { return { id: p.id, title: p.title }; }); },
  onPage: function (listener) {
    if (typeof listener !== "function") return function () {};
    listeners.push(listener);
    return function () { var at = listeners.indexOf(listener); if (at >= 0) listeners.splice(at, 1); };
  },
}));
`;
