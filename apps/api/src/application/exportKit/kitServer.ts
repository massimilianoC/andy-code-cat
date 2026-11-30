/**
 * The export kit's standalone server (PROMPT_PIPELINE_AND_CONTRACTS_REVIEW §9.6): one file,
 * `server/server.mjs`, generated from the template below and shipped in the ZIP when the version
 * has a capability that needs a server (capture forms, Arcade saves).
 *
 * Node 18 or later, built-ins only. It serves `site/` and answers the kit transport of the runtime
 * (`./_pf/…`, packages/contracts/src/andyRuntimeKit.ts): form submissions are validated with the
 * SAME function as the platform's submit route (`validateFormSubmission`, embedded from its
 * compiled source) and appended to `data/forms.json`; Arcade saves follow the platform's limits and
 * revision rules and live in `data/arcade_saves.json`. Both files keep the line format of the data
 * dump (one MongoDB Extended JSON document per line), so the owner imports them with `mongoimport`.
 *
 * Not in the server: TLS, accounts, an admin page, e-mail, the leaderboard. Logs carry method,
 * path, status and duration — never a field value.
 */
import {
    ANDY_KIT_PROTOCOL_VERSION,
    ARCADE_STATE_LIMITS,
    FORM_HONEYPOT_FIELD,
    FORM_SUBMISSION_MAX_BYTES,
    validateFormSubmission,
    type FormDefinitionV1,
} from "@andy-code-cat/contracts";

/** Bumps whenever the server's behaviour or its routes change. */
export const KIT_SERVER_VERSION = 1;

/** Dump files the server writes; the same names the data dump uses (`data/<capability>.json`). */
export const KIT_FORMS_FILE = "data/forms.json";
export const KIT_STATE_FILE = "data/arcade_saves.json";

/** `server/site.json`: what the server needs to know about this version. Public: no secrets. */
export interface KitSiteConfig {
    andyKit: typeof ANDY_KIT_PROTOCOL_VERSION;
    serverVersion: number;
    exportedAt: string;
    /** Capture forms of the version, as the deployed manifest declares them. Empty: no form route. */
    forms: FormDefinitionV1[];
    /** The privacy notice version the visitor saw, recorded with each submission (capture forms). */
    privacyNoticeVersion?: string;
    /** Arcade saves served (the version uses the Arcade SDK). */
    state: boolean;
}

export function buildKitSiteConfig(input: {
    exportedAt: Date;
    forms: FormDefinitionV1[];
    privacyNoticeVersion?: string;
    state: boolean;
}): KitSiteConfig {
    return {
        andyKit: ANDY_KIT_PROTOCOL_VERSION,
        serverVersion: KIT_SERVER_VERSION,
        exportedAt: input.exportedAt.toISOString(),
        forms: input.forms,
        ...(input.privacyNoticeVersion ? { privacyNoticeVersion: input.privacyNoticeVersion } : {}),
        state: input.state,
    };
}

/** Limits written into the generated server; the platform's own values. */
const LIMITS = {
    formBodyBytes: FORM_SUBMISSION_MAX_BYTES,
    formsPerIpWindow: 20,
    formsWindowMs: 10 * 60 * 1000,
    stateValueBytes: ARCADE_STATE_LIMITS.maxValueBytes,
    stateKeys: ARCADE_STATE_LIMITS.maxKeysPerPlayer,
    stateRequestsPerMinute: 240,
    honeypot: FORM_HONEYPOT_FIELD,
};

const TEMPLATE = String.raw`#!/usr/bin/env node
// Andy Code Cat — export kit server v__SERVER_VERSION__. Generated with the export; Node 18 or later,
// no dependencies. Usage: node server/server.mjs [--port 8080] [--host 127.0.0.1]
// Serves site/, stores form submissions in data/forms.json and game saves in data/arcade_saves.json.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const LIMITS = __LIMITS__;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const SITE_DIR = path.join(ROOT, "site");
const DATA_DIR = path.join(ROOT, "data");
const FORMS_FILE = path.join(ROOT, "__FORMS_FILE__");
const STATE_FILE = path.join(ROOT, "__STATE_FILE__");
const SITE = JSON.parse(fs.readFileSync(path.join(HERE, "site.json"), "utf8"));
const FORMS = new Map((SITE.forms || []).map((form) => [form.id, form]));

function option(name, fallback) {
  const index = process.argv.indexOf("--" + name);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}
const PORT = Number(option("port", process.env.PORT || 8080));
const HOST = option("host", "127.0.0.1");

// The platform's own validator, embedded from its compiled source: one validator, two hosts.
const validateFormSubmission = __VALIDATOR__;

const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2",
  ".ttf": "font/ttf", ".otf": "font/otf", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav",
  ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf",
  ".xml": "application/xml", ".webmanifest": "application/manifest+json",
};

function send(res, status, body, headers) {
  const payload = body === undefined ? "" : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, Object.assign({
    "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  }, headers || {}));
  res.end(payload);
}
const refuse = (res, status, code, extra) => send(res, status, Object.assign({ ok: false, code }, extra || {}));

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > max) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on("end", () => resolve(tooLarge ? null : Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// Writes and state changes come from pages of this site only.
function sameOrigin(req) {
  const host = req.headers.host;
  const source = req.headers.origin || req.headers.referer;
  if (!host || !source) return false;
  try { return new URL(source).host === host; } catch { return false; }
}

const hits = new Map();
function limited(bucket, ip, max, windowMs) {
  const now = Date.now();
  const key = bucket + "|" + ip;
  const recent = (hits.get(key) || []).filter((at) => now - at < windowMs);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max;
}

function ensureDataDir() { fs.mkdirSync(DATA_DIR, { recursive: true }); }

// ── Forms ───────────────────────────────────────────────────────────────────────────────────────
async function submitForm(req, res, formId, ip) {
  if (req.method !== "POST") return refuse(res, 405, "METHOD_NOT_ALLOWED");
  if (!/^application\/json\b/i.test(String(req.headers["content-type"] || ""))) return refuse(res, 415, "FORM_SUBMISSION_UNSUPPORTED_MEDIA_TYPE");
  const raw = await readBody(req, LIMITS.formBodyBytes);
  if (raw === null) return refuse(res, 413, "FORM_SUBMISSION_TOO_LARGE");
  if (!sameOrigin(req)) return refuse(res, 403, "FORM_ORIGIN_REFUSED");
  if (limited("forms", ip, LIMITS.formsPerIpWindow, LIMITS.formsWindowMs)) return refuse(res, 429, "FORM_RATE_LIMITED");
  let body;
  try { body = JSON.parse(raw.toString("utf8")); } catch { body = null; }
  const envelope = body && typeof body === "object" && !Array.isArray(body)
    && body.fields && typeof body.fields === "object" && !Array.isArray(body.fields)
    && Object.keys(body).every((key) => key === "fields" || key === "hp")
    && (body.hp === undefined || (typeof body.hp === "string" && body.hp.length <= 500))
    && Object.values(body.fields).every((value) => ["string", "number", "boolean"].indexOf(typeof value) >= 0);
  if (!envelope) return refuse(res, 400, "FORM_SUBMISSION_INVALID", { issues: [] });
  // A filled honeypot is answered as accepted and nothing is stored (same as the platform).
  if (typeof body.hp === "string" && body.hp !== "") return send(res, 202, { ok: true });
  const form = FORMS.get(formId);
  if (!form) return refuse(res, 404, "FORM_NOT_FOUND");
  const fields = Object.assign({}, body.fields);
  delete fields[LIMITS.honeypot];
  const validation = validateFormSubmission(form, fields);
  if (!validation.ok) return refuse(res, 400, "FORM_SUBMISSION_INVALID", { issues: validation.issues });
  const line = JSON.stringify({
    _id: crypto.randomUUID(),
    groupId: form.id,
    createdAt: { $date: new Date().toISOString() },
    data: Object.assign({ fields: validation.values, source: "export-kit" }, SITE.privacyNoticeVersion ? { privacyNoticeVersion: SITE.privacyNoticeVersion } : {}),
  });
  try {
    ensureDataDir();
    fs.appendFileSync(FORMS_FILE, line + "\n", "utf8");
  } catch (error) {
    console.error("[andy-kit] could not write " + path.relative(ROOT, FORMS_FILE) + ": " + (error && error.code ? error.code : "error"));
    return refuse(res, 503, "FORM_TEMPORARILY_UNAVAILABLE");
  }
  return send(res, 201, { ok: true });
}

// ── Arcade saves ────────────────────────────────────────────────────────────────────────────────
// subject → key → { id, revision, valueJson, sizeBytes, updatedAt }. Loaded once, written back
// whole through a temporary file and an atomic rename after every change.
const saves = new Map();
function loadSaves() {
  let text = "";
  try { text = fs.readFileSync(STATE_FILE, "utf8"); } catch { return; }
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const doc = JSON.parse(line);
      const data = doc.data || {};
      if (typeof data.player !== "string" || typeof doc.groupId !== "string") continue;
      if (!saves.has(data.player)) saves.set(data.player, new Map());
      const valueJson = JSON.stringify(data.value);
      saves.get(data.player).set(doc.groupId, {
        id: String(doc._id), revision: Number(data.revision) || 1, valueJson, sizeBytes: Buffer.byteLength(valueJson),
        updatedAt: doc.createdAt && doc.createdAt.$date ? doc.createdAt.$date : new Date().toISOString(),
      });
    } catch { /* a damaged line is skipped, never rewritten silently: it stays until the next save */ }
  }
}
function writeSaves() {
  const lines = [];
  for (const [player, keys] of saves) {
    for (const [key, entry] of keys) {
      lines.push(JSON.stringify({ _id: entry.id, groupId: key, createdAt: { $date: entry.updatedAt },
        data: { player, revision: entry.revision, sizeBytes: entry.sizeBytes, value: JSON.parse(entry.valueJson) } }));
    }
  }
  ensureDataDir();
  const temporary = STATE_FILE + "." + process.pid + ".tmp";
  fs.writeFileSync(temporary, lines.join("\n") + (lines.length ? "\n" : ""), "utf8");
  fs.renameSync(temporary, STATE_FILE);
}
const KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const COOKIE = "andy_kit_visitor";
function visitorOf(req, res) {
  const cookies = String(req.headers.cookie || "").split(";").map((part) => part.trim().split("="));
  const found = cookies.find((pair) => pair[0] === COOKIE && /^[a-f0-9]{32}$/.test(pair[1] || ""));
  let token = found ? found[1] : null;
  if (!token) {
    token = crypto.randomBytes(16).toString("hex");
    res.setHeader("Set-Cookie", COOKIE + "=" + token + "; HttpOnly; SameSite=Strict; Path=/");
  }
  return "visitor:" + crypto.createHash("sha256").update(token).digest("hex");
}
const entryDto = (key, entry) => ({ key, revision: entry.revision, sizeBytes: entry.sizeBytes, updatedAt: entry.updatedAt });

async function state(req, res, key, url, ip) {
  if (!SITE.state) return refuse(res, 404, "STATE_UNAVAILABLE");
  if (limited("state", ip, LIMITS.stateRequestsPerMinute, 60 * 1000)) return refuse(res, 429, "STATE_UNAVAILABLE");
  if (req.method !== "GET" && !sameOrigin(req)) return refuse(res, 403, "STATE_UNAVAILABLE");
  const subject = visitorOf(req, res);
  const keys = saves.get(subject) || new Map();
  if (key === null) {
    if (req.method !== "GET") return refuse(res, 405, "STATE_INVALID");
    return send(res, 200, { entries: [...keys].map(([name, entry]) => entryDto(name, entry)), limits: { maxValueBytes: LIMITS.stateValueBytes, maxKeysPerPlayer: LIMITS.stateKeys } });
  }
  if (!KEY_RE.test(key)) return refuse(res, 400, "STATE_INVALID");
  const current = keys.get(key);
  if (req.method === "GET") {
    if (!current) return refuse(res, 404, "STATE_NOT_FOUND");
    return send(res, 200, Object.assign(entryDto(key, current), { value: JSON.parse(current.valueJson) }));
  }
  if (req.method === "PUT") {
    const raw = await readBody(req, LIMITS.stateValueBytes + 1024);
    if (raw === null) return refuse(res, 413, "STATE_VALUE_TOO_LARGE");
    let body;
    try { body = JSON.parse(raw.toString("utf8")); } catch { body = null; }
    if (!body || typeof body !== "object" || !("value" in body) || body.value === undefined
      || !Number.isInteger(body.revision) || body.revision < 0 || Object.keys(body).some((name) => name !== "value" && name !== "revision")) {
      return refuse(res, 400, "STATE_INVALID");
    }
    const valueJson = JSON.stringify(body.value);
    const sizeBytes = Buffer.byteLength(valueJson);
    if (sizeBytes > LIMITS.stateValueBytes) return refuse(res, 413, "STATE_VALUE_TOO_LARGE");
    if (body.revision === 0 ? Boolean(current) : !current || current.revision !== body.revision) return refuse(res, 409, "STATE_REVISION_STALE");
    if (!current && keys.size >= LIMITS.stateKeys) return refuse(res, 409, "STATE_KEY_LIMIT");
    const next = { id: current ? current.id : crypto.randomUUID(), revision: (current ? current.revision : 0) + 1, valueJson, sizeBytes, updatedAt: new Date().toISOString() };
    keys.set(key, next);
    saves.set(subject, keys);
    try { writeSaves(); } catch (error) {
      if (current) keys.set(key, current); else keys.delete(key);
      console.error("[andy-kit] could not write " + path.relative(ROOT, STATE_FILE) + ": " + (error && error.code ? error.code : "error"));
      return refuse(res, 503, "STATE_UNAVAILABLE");
    }
    return send(res, 200, entryDto(key, next));
  }
  if (req.method === "DELETE") {
    const revision = Number(url.searchParams.get("revision"));
    if (!Number.isInteger(revision) || revision < 1) return refuse(res, 400, "STATE_INVALID");
    if (!current) return refuse(res, 404, "STATE_NOT_FOUND");
    if (current.revision !== revision) return refuse(res, 409, "STATE_REVISION_STALE");
    keys.delete(key);
    try { writeSaves(); } catch (error) {
      keys.set(key, current);
      console.error("[andy-kit] could not write " + path.relative(ROOT, STATE_FILE) + ": " + (error && error.code ? error.code : "error"));
      return refuse(res, 503, "STATE_UNAVAILABLE");
    }
    return send(res, 204);
  }
  return refuse(res, 405, "STATE_INVALID");
}

// ── Static files: site/ only ─────────────────────────────────────────────────────────────────
function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");
  let relative;
  try { relative = decodeURIComponent(pathname); } catch { return send(res, 400, "Bad request"); }
  if (relative.indexOf("\0") >= 0) return send(res, 400, "Bad request");
  let file = path.resolve(SITE_DIR, "." + relative);
  if (file !== SITE_DIR && !file.startsWith(SITE_DIR + path.sep)) return send(res, 404, "Not found");
  try { if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html"); } catch { return send(res, 404, "Not found"); }
  let content;
  try { content = fs.readFileSync(file); } catch { return send(res, 404, "Not found"); }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" });
  res.end(req.method === "HEAD" ? undefined : content);
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try { url = new URL(req.url || "/", "http://kit.local"); } catch { url = new URL("http://kit.local/"); }
  res.on("finish", () => console.log(req.method + " " + url.pathname + " " + res.statusCode + " " + (Date.now() - started) + "ms"));
  const ip = req.socket.remoteAddress || "unknown";
  try {
    const pathname = url.pathname;
    if (pathname === "/_pf/health") {
      return send(res, 200, { andyKit: __PROTOCOL__, version: SITE.serverVersion, forms: [...FORMS.keys()], state: Boolean(SITE.state) });
    }
    const formMatch = /^\/_pf\/forms\/([a-z0-9]+(?:-[a-z0-9]+)*)\/submit$/.exec(pathname);
    if (formMatch) return await submitForm(req, res, formMatch[1], ip);
    if (pathname === "/_pf/state") return await state(req, res, null, url, ip);
    const stateMatch = /^\/_pf\/state\/([^/]+)$/.exec(pathname);
    if (stateMatch) {
      let key;
      try { key = decodeURIComponent(stateMatch[1]); } catch { key = ""; }
      return await state(req, res, key, url, ip);
    }
    if (pathname.startsWith("/_pf/")) return send(res, 404, { ok: false, code: "NOT_FOUND" });
    return serveStatic(req, res, pathname);
  } catch (error) {
    console.error("[andy-kit] " + req.method + " " + url.pathname + " failed: " + (error && error.message ? error.message : "error"));
    if (!res.headersSent) send(res, 500, { ok: false, code: "SERVER_ERROR" });
  }
});

loadSaves();
server.listen(PORT, HOST, () => {
  const address = server.address();
  console.log("[andy-kit] serving " + path.relative(process.cwd(), SITE_DIR) + " at http://" + (HOST === "0.0.0.0" ? "localhost" : HOST) + ":" + address.port + "/");
  console.log("[andy-kit] forms: " + (FORMS.size ? [...FORMS.keys()].join(", ") + " → " + path.relative(process.cwd(), FORMS_FILE) : "none") + "; saves: " + (SITE.state ? path.relative(process.cwd(), STATE_FILE) : "off"));
});
`;

/** The generated `server/server.mjs`: the template with the limits and the platform validator. */
export function buildKitServerSource(): string {
    const replacements: Record<string, string> = {
        __SERVER_VERSION__: String(KIT_SERVER_VERSION),
        __LIMITS__: JSON.stringify(LIMITS),
        __FORMS_FILE__: KIT_FORMS_FILE,
        __STATE_FILE__: KIT_STATE_FILE,
        __PROTOCOL__: String(ANDY_KIT_PROTOCOL_VERSION),
        __VALIDATOR__: validateFormSubmission.toString(),
    };
    return TEMPLATE.replace(/__[A-Z_]+__/g, (token) => {
        const value = replacements[token];
        if (value === undefined) throw new Error(`Export kit server template: unknown placeholder ${token}`);
        return value;
    });
}
