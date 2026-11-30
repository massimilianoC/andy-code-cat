/**
 * The export kit's transport (docs/specs/ANDY_RUNTIME.md §3, PROMPT_PIPELINE_AND_CONTRACTS_REVIEW
 * §9.4). Registered in every bundle that carries a capability reaching a server (capture forms,
 * Arcade), so the bundle of a ZIP is byte-identical to the bundle of a publish; it is inert unless
 * the delivery's config names `transport: "kit"`, which only the ZIP export writes.
 *
 * With `kit`, forms and saves go to the standalone server shipped in the ZIP (`server/server.mjs`)
 * under `./_pf/…`. Whether that server is there is the one thing the platform cannot write in the
 * config (the same ZIP is opened from disk, uploaded to a static host or served by the kit server),
 * so it is established ONCE at boot:
 *
 * - `file:` page → no server, decided synchronously (no request is ever made);
 * - otherwise one `GET ./_pf/health`; the server is present only on `200` with `{ "andyKit": 1 }`.
 *
 * The result selects between "works" and "refused with a visible notice" — never between two
 * implementations of the same behaviour. It is logged once with `console.info` and readable as
 * `Andy.capabilities` (`server`: true | false | null while probing; `ready`: a promise of it).
 *
 * Saves follow the Arcade shell bridge (apps/web/lib/arcade/arcadeSaveBridge.ts): the transport
 * remembers the revision of every key it has seen, so each write names the revision it read, and
 * runs one request at a time.
 */
export const ANDY_KIT_HEALTH_PATH = "./_pf/health";
export const ANDY_KIT_API_PREFIX = "./_pf";
/** What `GET /_pf/health` of the kit server answers; the browser checks `andyKit === 1`. */
export const ANDY_KIT_PROTOCOL_VERSION = 1;

export const ANDY_KIT_TRANSPORT_SOURCE = String.raw`
var kitConfig = core.config();
if (kitConfig.transport === "kit") {
  var kitServer = location.protocol === "file:" ? false : null;
  var kitReady = (kitServer === false
    ? Promise.resolve(false)
    : fetch("${ANDY_KIT_HEALTH_PATH}", { cache: "no-store", credentials: "same-origin", headers: { "Accept": "application/json" } })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (body) { return Boolean(body && body.andyKit === ${ANDY_KIT_PROTOCOL_VERSION}); }, function () { return false; })
  ).then(function (present) {
    kitServer = present;
    try {
      console.info(present
        ? "[Andy] export kit: server found — forms and saves are stored in data/."
        : "[Andy] export kit: no server — forms and saves are refused (run server/server.mjs to enable them).");
    } catch (e) {}
    return present;
  });
  var capabilities = {};
  Object.defineProperty(capabilities, "transport", { value: "kit", enumerable: true });
  Object.defineProperty(capabilities, "server", { get: function () { return kitServer; }, enumerable: true });
  Object.defineProperty(capabilities, "ready", { value: kitReady, enumerable: false });
  Object.defineProperty(capabilities, "exportedAt", { value: typeof kitConfig.exportedAt === "string" ? kitConfig.exportedAt : null, enumerable: true });
  core.expose("capabilities", Object.freeze(capabilities));

  var json = function (method, path, body) {
    var init = { method: method, cache: "no-store", credentials: "same-origin", headers: { "Accept": "application/json" } };
    if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
    return fetch("${ANDY_KIT_API_PREFIX}" + path, init).then(function (response) {
      return response.json().then(function (payload) { return payload; }, function () { return null; }).then(function (payload) {
        if (response.ok) return payload;
        throw { code: payload && typeof payload.code === "string" ? payload.code : "STATE_UNAVAILABLE" };
      });
    }, function () { throw { code: "STATE_UNAVAILABLE" }; });
  };

  core.registerTransport("forms", "kit", {
    ready: kitReady,
    canSubmit: function () { return kitServer !== false; },
    submit: function (formId, body, settings, signal) {
      return kitReady.then(function (present) {
        if (!present) return null;
        return fetch("${ANDY_KIT_API_PREFIX}/forms/" + encodeURIComponent(formId) + "/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify(body),
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: signal,
        });
      });
    },
  });

  var revisions = null;
  var queue = Promise.resolve();
  var known = function () {
    if (revisions) return Promise.resolve(revisions);
    return json("GET", "/state").then(function (list) {
      revisions = {};
      (list && Array.isArray(list.entries) ? list.entries : []).forEach(function (entry) { revisions[entry.key] = entry.revision; });
      return revisions;
    });
  };
  var run = function (type, key, value) {
    return known().then(function (seen) {
      var path = "/state/" + encodeURIComponent(key);
      if (type === "load") {
        return json("GET", path).then(function (entry) { seen[key] = entry.revision; return entry.value === undefined ? null : entry.value; },
          function (error) { if (error && error.code === "STATE_NOT_FOUND") { delete seen[key]; return null; } throw error; });
      }
      if (type === "save") {
        return json("PUT", path, { value: value, revision: seen[key] || 0 }).then(function (entry) { seen[key] = entry.revision; return true; });
      }
      if (seen[key] === undefined) return false;
      return json("DELETE", path + "?revision=" + seen[key]).then(function () { delete seen[key]; return true; },
        function (error) { if (error && error.code === "STATE_NOT_FOUND") { delete seen[key]; return false; } throw error; });
    });
  };
  core.registerTransport("state", "kit", {
    ready: kitReady,
    available: function () { return kitServer !== false; },
    request: function (type, key, value) {
      var next = queue.then(function () {
        return kitReady.then(function (present) {
          if (!present) throw { code: "STATE_UNAVAILABLE" };
          return run(type, key, value);
        });
      });
      queue = next.catch(function () {});
      return next;
    },
  });
}
`;
