/**
 * Scripts run inside the captured page (docs/specs/WEB_REFERENCE_MODULE.md §4).
 *
 * They are strings on purpose: esbuild (tsx, vitest) may inject `__name()` helpers into functions,
 * which do not exist in the page (same note as PuppeteerCaptureService.captureHtml). They only read
 * the page, except HIDE_CONSENT_OVERLAYS, which hides cookie/consent layers so they are not measured.
 */

/** Hides common cookie/consent banners (known CMP selectors + a fixed-layer heuristic). Returns how many layers it hid. */
export const HIDE_CONSENT_OVERLAYS = `(function () {
  var selectors = [
    "#onetrust-consent-sdk", "#onetrust-banner-sdk", ".onetrust-pc-dark-filter",
    "#CybotCookiebotDialog", "#CybotCookiebotDialogBodyUnderlay",
    "#iubenda-cs-banner", ".iubenda-cs-container", "#didomi-host", "#usercentrics-root",
    ".qc-cmp2-container", "#qc-cmp2-container", ".cky-consent-container", ".cky-overlay",
    ".cmplz-cookiebanner", "#cookie-law-info-bar", "#cookie-notice", ".cc-window", ".cc-banner",
    "#truste-consent-track", ".truste_overlay", "[id^=sp_message_container]", "#cookiescript_injected",
    "#cookie-banner", ".cookie-banner", "#cookieConsent", ".cookie-consent", "#gdpr-cookie-message"
  ];
  var style = document.createElement("style");
  style.textContent = selectors.join(",") + "{display:none !important;visibility:hidden !important}"
    + "html,body{overflow:auto !important}";
  (document.head || document.documentElement).appendChild(style);
  var hidden = 0;
  var vw = window.innerWidth, vh = window.innerHeight;
  var candidates = document.querySelectorAll("div, section, aside, dialog, form, iframe");
  for (var i = 0; i < candidates.length && i < 4000; i++) {
    var el = candidates[i];
    var s = getComputedStyle(el);
    if (s.position !== "fixed" && s.position !== "sticky") continue;
    if (s.display === "none") continue;
    var r = el.getBoundingClientRect();
    var text = (el.innerText || "").slice(0, 3000).toLowerCase();
    var consent = /cookie|consent|consenso|gdpr/.test(text) && text.length < 2500;
    var backdrop = r.width >= vw * 0.8 && r.height >= vh * 0.8 && text.trim().length < 20 && el.tagName !== "IFRAME";
    var consentFrame = el.tagName === "IFRAME" && /consent|cookie|cmp/i.test(el.getAttribute("src") || "");
    if (consent || backdrop || consentFrame) { el.style.setProperty("display", "none", "important"); hidden++; }
  }
  return hidden;
})()`;

/** Scrolls down in steps (capped) to trigger lazy loading, then back to the top. Call as `(SRC)(maxPx, delayMs)`. */
export const SCROLL_FOR_LAZY_CONTENT = `(async function (maxPx, delayMs) {
  Array.prototype.forEach.call(document.querySelectorAll('img[loading="lazy"]'), function (img) { img.loading = "eager"; });
  var limit = Math.min(document.documentElement.scrollHeight, maxPx);
  var step = Math.max(200, Math.floor(window.innerHeight * 0.8));
  for (var y = 0; y < limit; y += step) {
    window.scrollTo(0, y);
    await new Promise(function (resolve) { setTimeout(resolve, delayMs); });
  }
  window.scrollTo(0, 0);
})`;

/**
 * Measures the page. Call as `(SRC)(options)`; returns a PageExtraction (see the domain type).
 * Colours are converted to sRGB hex in the page itself (a 1×1 canvas handles any CSS colour syntax).
 */
export const EXTRACT_PAGE = `(function (opts) {
  var vw = window.innerWidth, vh = window.innerHeight;
  var body = document.body || document.documentElement;
  var docH = Math.max(document.documentElement.scrollHeight, body.scrollHeight || 0);
  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|BR|HEAD|TITLE|OPTION)$/;
  var COLOR_RE = /(rgba?\\([^)]*\\)|#[0-9a-fA-F]{3,8}\\b|oklch\\([^)]*\\)|oklab\\([^)]*\\)|lab\\([^)]*\\)|lch\\([^)]*\\)|hsla?\\([^)]*\\)|color\\([^)]*\\))/g;

  var styles = new Map();
  function cs(el) { var s = styles.get(el); if (!s) { s = getComputedStyle(el); styles.set(el, s); } return s; }
  function isVisible(el) {
    var s = cs(el);
    if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) === 0) return false;
    var r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }
  function box(el) { var r = el.getBoundingClientRect(); return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height }; }
  function clean(text) { return String(text || "").replace(/\\s+/g, " ").trim(); }
  function attr(el, name) { var v = el.getAttribute && el.getAttribute(name); return v ? String(v) : ""; }

  // --- colours -------------------------------------------------------------------------------
  var canvas = document.createElement("canvas"); canvas.width = 1; canvas.height = 1;
  var ctx = canvas.getContext("2d", { willReadFrequently: true });
  var colorCache = new Map();
  function hex(r, g, b) { return "#" + [r, g, b].map(function (v) { return ("0" + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(""); }
  function toColor(css) {
    if (!css || css === "transparent" || css === "none" || css === "initial") return null;
    if (colorCache.has(css)) return colorCache.get(css);
    var out = null;
    var m = /^rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:\\s*[,\\/]\\s*([\\d.]+%?))?\\s*\\)$/.exec(css);
    if (m) {
      var a = m[4] === undefined ? 1 : (m[4].slice(-1) === "%" ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
      out = { hex: hex(+m[1], +m[2], +m[3]), alpha: a };
    } else if (ctx) {
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "rgba(0,0,0,0)"; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1);
      var d = ctx.getImageData(0, 0, 1, 1).data;
      out = d[3] === 0 ? null : { hex: hex(d[0], d[1], d[2]), alpha: d[3] / 255 };
    }
    colorCache.set(css, out);
    return out;
  }
  var colorTally = new Map();
  function addColor(role, css, weight) {
    var c = toColor(css);
    if (!c || c.alpha < 0.5 || !(weight > 0)) return;
    var key = role + "|" + c.hex;
    colorTally.set(key, (colorTally.get(key) || 0) + weight);
  }
  function luminance(h) { var v = parseInt(h.slice(1), 16); return (0.2126 * (v >> 16 & 255) + 0.7152 * (v >> 8 & 255) + 0.0722 * (v & 255)) / 255; }
  function spread(h) { var v = parseInt(h.slice(1), 16); var r = v >> 16 & 255, g = v >> 8 & 255, b = v & 255; return (Math.max(r, g, b) - Math.min(r, g, b)) / 255; }

  // Painted area: a grid of points over the page (capped height); the topmost element at each point
  // and the first ancestor that paints an opaque background. Fixed/sticky layers count once.
  var sampleHeight = Math.min(docH, opts.maxHeight);
  var cols = 16, rows = 10, cellW = vw / cols, cellH = vh / rows, cellArea = cellW * cellH;
  var fixedCache = new Map();
  function isFixed(el) {
    if (fixedCache.has(el)) return fixedCache.get(el);
    var result = false;
    for (var n = el; n && n !== body; n = n.parentElement) { var p = cs(n).position; if (p === "fixed" || p === "sticky") { result = true; break; } }
    fixedCache.set(el, result);
    return result;
  }
  for (var top = 0; top < sampleHeight; top += vh) {
    window.scrollTo(0, top);
    var scrolled = window.scrollY;
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var px = (c + 0.5) * cellW, py = (r + 0.5) * cellH;
      if (scrolled + py > sampleHeight) continue;
      var hit = document.elementFromPoint(px, py);
      if (!hit) continue;
      if (top > 0 && isFixed(hit)) continue;
      if (/^(IMG|VIDEO|CANVAS|PICTURE|IFRAME|svg)$/i.test(hit.tagName) || (hit.closest && hit.closest("svg"))) continue;
      var painted = false;
      for (var n = hit; n; n = n.parentElement) {
        var s = cs(n);
        if (s.backgroundImage && s.backgroundImage !== "none") {
          if (/url\\(/.test(s.backgroundImage)) { painted = true; break; }
          var stops = s.backgroundImage.match(COLOR_RE);
          if (stops && stops.length) { for (var k = 0; k < stops.length; k++) addColor("gradient", stops[k], cellArea / stops.length); painted = true; break; }
        }
        var bg = toColor(s.backgroundColor);
        if (bg && bg.alpha >= 0.5) { addColor("background", s.backgroundColor, cellArea); painted = true; break; }
      }
      if (!painted) addColor("background", "rgb(255, 255, 255)", cellArea);
    }
  }
  window.scrollTo(0, 0);

  // --- one pass over the visible elements ----------------------------------------------------
  var all = body.getElementsByTagName("*");
  var els = [];
  for (var i = 0; i < all.length && els.length < opts.maxElements; i++) {
    var e = all[i];
    if (SKIP.test(e.tagName)) continue;
    if (e.tagName.toLowerCase() !== "svg" && e.closest && e.closest("svg")) continue;
    if (isVisible(e)) els.push(e);
  }
  function tallyAdd(map, key) { map.set(key, (map.get(key) || 0) + 1); }
  var radii = new Map(), buttonRadii = new Map(), shadows = new Map(), gaps = new Map();
  var buttonFont = null;
  function isButton(el, s) {
    var tag = el.tagName;
    if (tag === "BUTTON" || attr(el, "role") === "button") return true;
    if (tag === "INPUT") return /^(submit|button)$/i.test(attr(el, "type"));
    if (tag !== "A") return false;
    if (/(^|[\\s_-])(btn|button|cta)([\\s_-]|$)/i.test(attr(el, "class"))) return true;
    var bg = toColor(s.backgroundColor);
    return !!(bg && bg.alpha >= 0.5 && parseFloat(s.paddingLeft) >= 8);
  }
  function fontSample(el) {
    var s = cs(el), size = parseFloat(s.fontSize) || 16;
    return {
      family: s.fontFamily, sizePx: size, weight: parseInt(s.fontWeight, 10) || 400,
      lineHeight: s.lineHeight === "normal" ? null : (parseFloat(s.lineHeight) / size) || null,
      letterSpacingPx: s.letterSpacing === "normal" ? 0 : (parseFloat(s.letterSpacing) || 0),
      textTransform: s.textTransform, italic: s.fontStyle === "italic"
    };
  }
  for (var j = 0; j < els.length; j++) {
    var el = els[j], st = cs(el), rect = el.getBoundingClientRect();
    var area = rect.width * rect.height;
    // text ink
    var own = 0;
    for (var t = el.firstChild; t; t = t.nextSibling) if (t.nodeType === 3) own += t.textContent.trim().length;
    if (own > 0) {
      var size = parseFloat(st.fontSize) || 16;
      addColor(el.closest("a") ? "link" : "text", st.color, own * size * size * 0.5);
    }
    var button = isButton(el, st);
    if (button) {
      var bbg = toColor(st.backgroundColor);
      if (bbg && bbg.alpha >= 0.5) addColor("accent", st.backgroundColor, Math.max(area, 1));
      else if (parseFloat(st.borderTopWidth) >= 1) addColor("accent", st.borderTopColor, Math.max(area, 1) * 0.3);
      if (!buttonFont && clean(el.innerText || el.value).length > 0) buttonFont = fontSample(el);
    }
    // shape: only boxes that are actually drawn (background, border or shadow)
    var drawn = (toColor(st.backgroundColor) || { alpha: 0 }).alpha >= 0.5 || parseFloat(st.borderTopWidth) >= 1 || st.boxShadow !== "none" || el.tagName === "IMG";
    // Full-width bands (sections, header, footer) are square by nature and say nothing about corners.
    if (drawn && rect.width >= 24 && rect.height >= 16 && rect.width < vw * 0.9) {
      var rad = st.borderTopLeftRadius;
      if (/px$/.test(rad) && rad.indexOf(" ") < 0) {
        var value = Math.round(parseFloat(rad));
        if (value >= 100 || value >= rect.height / 2) value = 999;
        tallyAdd(button ? buttonRadii : radii, value);
      }
    }
    if (st.boxShadow && st.boxShadow !== "none") tallyAdd(shadows, st.boxShadow.slice(0, 120));
    if (/flex|grid/.test(st.display)) {
      var gap = parseFloat(st.rowGap) || parseFloat(st.columnGap);
      if (gap > 0) tallyAdd(gaps, Math.round(gap));
    }
  }
  function tallyList(map, key) { var out = []; map.forEach(function (count, k) { var item = { count: count }; item[key] = k; out.push(item); }); return out.sort(function (a, b) { return b.count - a.count; }).slice(0, 12); }

  // --- typography ----------------------------------------------------------------------------
  function firstVisible(selector) { var list = document.querySelectorAll(selector); for (var i = 0; i < list.length && i < 50; i++) if (isVisible(list[i]) && clean(list[i].innerText).length) return list[i]; return null; }
  var h1 = firstVisible("h1"), h2 = firstVisible("h2"), h3 = firstVisible("h3");
  var bodyFont = null, bestText = 0, byFont = new Map();
  var paragraphs = document.querySelectorAll("p");
  for (var q = 0; q < paragraphs.length && q < 400; q++) {
    var p = paragraphs[q];
    if (!isVisible(p)) continue;
    var ps = cs(p), key = ps.fontFamily + "|" + ps.fontSize;
    var total = (byFont.get(key) || { n: 0, el: p }); total.n += clean(p.innerText).length; byFont.set(key, total);
  }
  byFont.forEach(function (entry) { if (entry.n > bestText) { bestText = entry.n; bodyFont = fontSample(entry.el); } });
  if (!bodyFont) bodyFont = fontSample(body);
  var loadedFonts = [];
  try { document.fonts.forEach(function (f) { var fam = f.family.replace(/^["']|["']$/g, ""); if (f.status === "loaded" && loadedFonts.indexOf(fam) < 0 && loadedFonts.length < 10) loadedFonts.push(fam); }); } catch (e) {}

  // --- CSS custom properties on :root ---------------------------------------------------------
  var varNames = [];
  var rootStyle = getComputedStyle(document.documentElement);
  for (var v = 0; v < rootStyle.length && varNames.length < 200; v++) if (rootStyle[v].indexOf("--") === 0) varNames.push(rootStyle[v]);
  function collect(rules, depth) {
    for (var i = 0; rules && i < rules.length; i++) {
      var rule = rules[i];
      if (rule.selectorText && /(^|,)\\s*(:root|html)\\s*(,|$)/.test(rule.selectorText)) {
        for (var k = 0; k < rule.style.length; k++) { var name = rule.style[k]; if (name.indexOf("--") === 0 && varNames.indexOf(name) < 0 && varNames.length < 200) varNames.push(name); }
      }
      if (rule.cssRules && depth < 3) collect(rule.cssRules, depth + 1);
    }
  }
  for (var sh = 0; sh < document.styleSheets.length; sh++) { try { collect(document.styleSheets[sh].cssRules, 0); } catch (e) { /* cross-origin sheet */ } }
  var cssVariables = [];
  for (var w = 0; w < varNames.length && cssVariables.length < 80; w++) {
    var raw = rootStyle.getPropertyValue(varNames[w]).trim();
    if (!raw) continue;
    var asColor = /^(#|rgb|hsl|oklch|oklab|lab\\(|lch\\(|color\\()/i.test(raw) ? toColor(raw) : null;
    cssVariables.push({ name: varNames[w], value: asColor ? asColor.hex : raw.slice(0, 120) });
  }

  // --- meta ----------------------------------------------------------------------------------
  function metaContent(selector) { var m = document.querySelector(selector); return m ? clean(m.getAttribute("content") || m.getAttribute("href")) : ""; }
  var og = {};
  var ogTags = document.querySelectorAll("meta[property^='og:']");
  for (var o = 0; o < ogTags.length && Object.keys(og).length < 12; o++) og[ogTags[o].getAttribute("property")] = clean(ogTags[o].getAttribute("content")).slice(0, 300);
  var meta = {
    title: clean(document.title).slice(0, 200),
    description: metaContent("meta[name='description']").slice(0, 400),
    lang: clean(document.documentElement.lang).slice(0, 20),
    og: og,
    themeColor: metaContent("meta[name='theme-color']") || null,
    canonical: metaContent("link[rel='canonical']") || null,
    generator: metaContent("meta[name='generator']").slice(0, 80) || null
  };

  // --- section outline -----------------------------------------------------------------------
  function significant(el) {
    return Array.prototype.filter.call(el.children, function (child) { return !SKIP.test(child.tagName) && isVisible(child) && child.getBoundingClientRect().height >= 40; });
  }
  function flatten(el, depth) {
    var kids = significant(el);
    var tall = el.getBoundingClientRect().height > vh * 2.5;
    var semantic = /^(HEADER|FOOTER|NAV|SECTION|ARTICLE|ASIDE)$/.test(el.tagName);
    var wrapper = el === body || el.tagName === "MAIN" || attr(el, "role") === "main" || (tall && !semantic) || (kids.length === 1 && !semantic);
    // An element whose children are headings and paragraphs is a section, not a wrapper of sections.
    var holdsText = kids.some(function (k) { return /^(H[1-6]|P|UL|OL|BLOCKQUOTE|FORM|TABLE)$/.test(k.tagName); });
    if (depth < 6 && wrapper && !holdsText && kids.length >= 1) { var out = []; kids.forEach(function (k) { out.push.apply(out, flatten(k, depth + 1)); }); return out; }
    return [el];
  }
  var blocks = [];
  blocks = flatten(body, 0);
  blocks = blocks.slice(0, 24);
  var KW = {
    testimonials: /testimon|review|recension|opinion|dicono di noi|clients say|customers say|quote/,
    pricing: /pricing|price|prezz|tariff|listino|\\bplans?\\b|\\bpiani\\b|abbonament/,
    faq: /\\bfaq|domande frequenti|questions/,
    contact: /contact|contatt|get in touch|dove siamo|scrivici/,
    newsletter: /newsletter|subscribe|iscriviti/,
    team: /\\bteam\\b|\\bstaff\\b|squadra/,
    about: /about|chi siamo|la nostra storia|our story|who we are/,
    logos: /logo|partner|clients|clienti|brands|trusted/,
    gallery: /galler|portfolio|our work|lavori|progetti|showcase/,
    stats: /\\bstats|numbers|numeri|in cifre|counter/,
    blog: /blog|news|articol|journal|magazine|insights/,
    features: /feature|service|serviz|benefit|vantagg|\\bwhy\\b|perch|what we do|cosa facciamo|soluzion/,
    cta: /\\bcta\\b|call-to-action|get started|inizia|prenota|book now|start now/
  };
  var PRICE = /[€$£]\\s?\\d|\\d\\s?[€$£]|\\/\\s?(mese|month|mo|anno|year)\\b/gi;
  function columnsOf(b) {
    var queue = [{ el: b, d: 0 }], best = 0, seen = 0, bw = b.getBoundingClientRect().width;
    while (queue.length && seen < 80) {
      var item = queue.shift(); seen++;
      var kids = Array.prototype.filter.call(item.el.children, function (k) { var r = k.getBoundingClientRect(); return isVisible(k) && r.width >= Math.max(120, bw * 0.12); });
      if (kids.length >= 2) {
        var firstTop = kids[0].getBoundingClientRect().top, row = 0;
        for (var i = 0; i < kids.length; i++) if (Math.abs(kids[i].getBoundingClientRect().top - firstTop) <= 10) row++;
        if (row > best) best = row;
      }
      if (item.d < 4) kids.forEach(function (k) { queue.push({ el: k, d: item.d + 1 }); });
    }
    return best >= 2 ? best : null;
  }
  function mediaOf(b, rb) {
    var bs = cs(b);
    if (bs.backgroundImage && /url\\(/.test(bs.backgroundImage)) return "background";
    var media = b.querySelectorAll("img, video, picture, canvas"), largest = null, largestArea = 0;
    for (var i = 0; i < media.length && i < 60; i++) { var r = media[i].getBoundingClientRect(); var a = r.width * r.height; if (a > largestArea && isVisible(media[i])) { largestArea = a; largest = r; } }
    if (!largest || largest.width < rb.w * 0.25) return null;
    if (largest.width >= rb.w * 0.8) return "full";
    return (largest.left + window.scrollX + largest.width / 2) < rb.x + rb.w / 2 ? "left" : "right";
  }
  function toneOf(b) {
    for (var n = b; n; n = n.parentElement) {
      var s = cs(n);
      if (s.backgroundImage && /url\\(/.test(s.backgroundImage)) return { tone: "image", hex: null };
      var c = toColor(s.backgroundColor);
      if (c && c.alpha >= 0.5) return { tone: spread(c.hex) > 0.25 ? "colour" : luminance(c.hex) < 0.4 ? "dark" : "light", hex: c.hex };
    }
    return { tone: "light", hex: null };
  }
  var outline = [], paddings = [], heroSeen = false;
  blocks.forEach(function (b, index) {
    var tag = b.tagName.toLowerCase(), role = attr(b, "role").toLowerCase();
    var hay = (b.id + " " + attr(b, "class")).toLowerCase().slice(0, 300);
    var hEl = b.querySelector("h1, h2, h3");
    var heading = hEl ? clean(hEl.innerText).slice(0, 80) : null;
    hay += " " + (heading || "").toLowerCase();
    var text = clean(b.innerText);
    var rb = box(b);
    var imgs = Array.prototype.filter.call(b.querySelectorAll("img"), function (im) { var r = im.getBoundingClientRect(); return r.width * r.height >= 4096; }).length;
    var inputs = b.querySelectorAll("input:not([type=hidden]), textarea, select").length;
    var buttons = b.querySelectorAll("button, [role=button], input[type=submit], a[class*=btn], a[class*=button]").length;
    var prices = (text.match(PRICE) || []).length;
    var columns = columnsOf(b);
    var kind;
    if (tag === "header" || role === "banner" || (index === 0 && b.querySelector("nav") && rb.h < 220)) kind = "header";
    else if (tag === "footer" || role === "contentinfo" || (index === blocks.length - 1 && /©|copyright|p\\.\\s?iva|\\bvat\\b/i.test(text))) kind = "footer";
    else if (tag === "nav") kind = "nav";
    else if (KW.testimonials.test(hay) || b.querySelectorAll("blockquote").length >= 2) kind = "testimonials";
    else if (KW.pricing.test(hay) || prices >= 2) kind = "pricing";
    else if (KW.faq.test(hay) || b.querySelectorAll("details").length >= 3) kind = "faq";
    else if (KW.newsletter.test(hay)) kind = "newsletter";
    else if (KW.contact.test(hay) || inputs >= 3) kind = "contact";
    else if (!heroSeen && (b.querySelector("h1") || (rb.y < vh * 0.9 && rb.h >= vh * 0.45))) kind = "hero";
    else if (KW.team.test(hay)) kind = "team";
    else if (KW.about.test(hay)) kind = "about";
    else if (KW.logos.test(hay) && imgs >= 4) kind = "logos";
    else if (KW.gallery.test(hay) || (imgs >= 6 && text.length < imgs * 80)) kind = "gallery";
    else if (KW.stats.test(hay)) kind = "stats";
    else if (KW.blog.test(hay)) kind = "blog";
    else if (KW.features.test(hay) || (columns && columns >= 3)) kind = "features";
    else if (KW.cta.test(hay) || (text.length < 350 && buttons >= 1)) kind = "cta";
    else kind = "content";
    if (kind === "hero") heroSeen = true;
    var tone = toneOf(b);
    var inner = significant(b)[0];
    var pad = Math.max(parseFloat(cs(b).paddingTop) || 0, parseFloat(cs(b).paddingBottom) || 0, inner ? Math.max(parseFloat(cs(inner).paddingTop) || 0, parseFloat(cs(inner).paddingBottom) || 0) : 0);
    if (kind !== "header" && kind !== "nav" && kind !== "footer") paddings.push(Math.round(pad));
    outline.push({ role: kind, tag: tag, heading: heading, heightPx: Math.round(rb.h), columns: columns, media: mediaOf(b, rb), tone: tone.tone, backgroundHex: tone.hex });
  });
  var landmarks = [];
  [["header", "header, [role=banner]"], ["nav", "nav, [role=navigation]"], ["main", "main, [role=main]"], ["aside", "aside, [role=complementary]"], ["footer", "footer, [role=contentinfo]"], ["form", "form"]].forEach(function (pair) {
    var found = document.querySelector(pair[1]);
    if (found && isVisible(found)) landmarks.push(pair[0]);
  });

  // --- logo candidates -----------------------------------------------------------------------
  var logos = [];
  var header = document.querySelector("header, [role=banner]") || (blocks[0] || null);
  var scope = header || body;
  var marks = scope.querySelectorAll("img, svg, [class*=logo i], [id*=logo i]");
  for (var g = 0; g < marks.length && g < 60 && logos.length < 4; g++) {
    var mk = marks[g];
    var target = /^(IMG|svg)$/i.test(mk.tagName) ? mk : mk.querySelector("img, svg");
    if (!target || !isVisible(target)) continue;
    var hayLogo = (attr(mk, "class") + " " + attr(mk, "id") + " " + attr(target, "class") + " " + attr(target, "alt") + " " + attr(target, "src") + " " + attr(target, "aria-label")).toLowerCase();
    var link = target.closest("a");
    var homeLink = link && /^(\\/|\\.\\/|#?)$|^https?:\\/\\/[^\\/]+\\/?$/.test(attr(link, "href"));
    if (!/logo/.test(hayLogo) && !(header && homeLink)) continue;
    var tr = target.getBoundingClientRect();
    var src = target.tagName === "IMG" ? (target.currentSrc || target.src || null) : null;
    if (logos.some(function (l) { return l.src === src && src; })) continue;
    logos.push({ kind: target.tagName === "IMG" ? "img" : "svg", src: src ? String(src).slice(0, 500) : null, alt: attr(target, "alt").slice(0, 120) || attr(target, "aria-label").slice(0, 120) || null, width: Math.round(tr.width), height: Math.round(tr.height) });
  }
  var icon = document.querySelector("link[rel~='icon'], link[rel='apple-touch-icon']");
  if (icon && icon.href) logos.push({ kind: "favicon", src: String(icon.href).slice(0, 500), alt: null, width: 0, height: 0 });
  if (og["og:image"]) logos.push({ kind: "og:image", src: og["og:image"], alt: null, width: 0, height: 0 });

  // --- images --------------------------------------------------------------------------------
  var images = [];
  var imgList = document.images;
  for (var m2 = 0; m2 < imgList.length && m2 < 400; m2++) {
    var im = imgList[m2];
    if (!isVisible(im)) continue;
    var ir = im.getBoundingClientRect();
    if (ir.width < 48 || ir.height < 48) continue;
    var isrc = String(im.currentSrc || im.src || "");
    if (!isrc) continue;
    images.push({ src: isrc.indexOf("data:") === 0 ? "data:…" : isrc.slice(0, 500), alt: attr(im, "alt").slice(0, 160), width: Math.round(ir.width), height: Math.round(ir.height), kind: "img" });
  }
  for (var bi = 0; bi < els.length; bi++) {
    var bgEl = els[bi], bgs = cs(bgEl).backgroundImage, um = bgs && /url\\(["']?([^"')]+)["']?\\)/.exec(bgs);
    if (!um) continue;
    var br = bgEl.getBoundingClientRect();
    if (br.width < 100 || br.height < 100) continue;
    var absolute = um[1];
    try { absolute = new URL(um[1], location.href).href; } catch (e) {}
    images.push({ src: um[1].indexOf("data:") === 0 ? "data:…" : absolute.slice(0, 500), alt: "", width: Math.round(br.width), height: Math.round(br.height), kind: "background" });
  }
  images.sort(function (a, b) { return b.width * b.height - a.width * a.height; });
  images = images.slice(0, opts.maxImages);

  // --- text sample for the tone --------------------------------------------------------------
  var root = document.querySelector("main, [role=main]") || body;
  var parts = [], seenText = new Set(), length = 0;
  var textEls = root.querySelectorAll("h1, h2, h3, p, li, blockquote");
  for (var x = 0; x < textEls.length && length < opts.textChars; x++) {
    var te = textEls[x];
    if (te.closest("header, nav, footer, aside, [aria-hidden=true]") || !isVisible(te)) continue;
    var tt = clean(te.innerText);
    if (tt.length < (/^H/.test(te.tagName) ? 3 : 20) || seenText.has(tt)) continue;
    seenText.add(tt); parts.push(tt); length += tt.length + 1;
  }

  var colors = [];
  colorTally.forEach(function (weight, key) { var split = key.split("|"); colors.push({ role: split[0], hex: split[1], weight: Math.round(weight) }); });

  return {
    meta: meta,
    colors: colors,
    cssVariables: cssVariables,
    typography: { h1: h1 ? fontSample(h1) : null, h2: h2 ? fontSample(h2) : null, h3: h3 ? fontSample(h3) : null, body: bodyFont, button: buttonFont },
    loadedFonts: loadedFonts,
    radii: tallyList(radii, "px"),
    buttonRadii: tallyList(buttonRadii, "px"),
    shadows: tallyList(shadows, "value"),
    sectionPaddings: paddings,
    gaps: tallyList(gaps, "px"),
    logoCandidates: logos,
    outline: outline,
    landmarks: landmarks,
    textSample: parts.join("\\n").slice(0, opts.textChars),
    images: images,
    documentHeight: docH,
    visibleTextLength: clean(body.innerText).length,
    htmlHead: document.documentElement.outerHTML.slice(0, 60000)
  };
})`;
