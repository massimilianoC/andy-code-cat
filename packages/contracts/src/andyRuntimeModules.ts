/**
 * Browser sources of the platform runtime modules (docs/specs/ANDY_RUNTIME.md).
 *
 * Each module is the BODY of a function `(core, Andy)`: the bundle builder (andyRuntime.ts) wraps
 * it, so a module never touches a global to find the runtime and platform internals (`core`) never
 * reach `window`. `Andy` is the public object generated code may use; `core` is the registry:
 * modules, delivery adapters, transports, events and refusals.
 *
 * Sources are plain strings shared by the API (publish, ZIP, preview compiled on the server) and
 * the web (workspace preview, Arcade shell), so both deliver the same bytes for the same plan.
 */
import { ANDY_REFUSED_EVENT } from "./andyRuntimeErrors";

/** Version of the public `window.Andy` object; bumps only on an additive change of its surface. */
export const ANDY_SDK_VERSION = 1;

/**
 * The core. Reads the public config from its own script tag (`data-andy-config`: JSON, never
 * executable, so a published page needs no inline script), keeps the registries and boots the
 * modules once the document is parsed. Transports are named per capability: a module asks
 * `core.transport("forms")` and gets the one `config.transport` names ("platform" unless the
 * delivery says otherwise), or null — never a substitute.
 */
export const ANDY_CORE_SOURCE = String.raw`
var script = document.currentScript;
var config = {};
try {
  var raw = script && script.getAttribute ? script.getAttribute("data-andy-config") : null;
  if (raw) config = JSON.parse(raw) || {};
} catch (e) { config = {}; }
var mounted = [];
var adapters = {};
var transports = {};
var booted = false;
var Andy = { version: SDK_VERSION, modules: MODULE_IDS.slice() };
var core = {
  config: function () { return config; },
  registerModule: function (module) {
    if (!module || typeof module.mount !== "function") return;
    mounted.push(module);
    if (booted) module.mount(core);
  },
  registerAdapter: function (mode, adapter) {
    if (typeof mode === "string" && adapter && typeof adapter.deliver === "function") adapters[mode] = adapter;
  },
  getAdapter: function (mode) { return adapters[mode]; },
  registerTransport: function (capability, name, transport) {
    if (typeof capability === "string" && typeof name === "string" && transport) transports[capability + ":" + name] = transport;
  },
  transport: function (capability) {
    var name = typeof config.transport === "string" ? config.transport : "platform";
    return transports[capability + ":" + name] || null;
  },
  refuse: function (capability, op, code, message) {
    var error = new Error(message || ("Andy " + capability + "." + op + ": " + code));
    error.code = code;
    try {
      document.dispatchEvent(new CustomEvent("${ANDY_REFUSED_EVENT}", { detail: Object.freeze({ capability: capability, op: op, code: code }) }));
    } catch (e) {}
    return error;
  },
  emit: function (name, detail, cancelable) {
    return document.dispatchEvent(new CustomEvent(name, {
      detail: Object.freeze(Object.assign({ version: "pf-event-v1" }, detail || {})),
      cancelable: Boolean(cancelable),
    }));
  },
  expose: function (name, value) {
    Object.defineProperty(Andy, name, { value: value, enumerable: true, writable: false, configurable: false });
  },
  seal: function () {
    Object.freeze(Andy.modules);
    Object.freeze(Andy);
    var boot = function () {
      if (booted) return;
      booted = true;
      for (var i = 0; i < mounted.length; i++) { try { mounted[i].mount(core); } catch (e) { setTimeout(function (err) { return function () { throw err; }; }(e)); } }
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
    else setTimeout(boot, 0);
  },
};
window.Andy = Andy;
`;

export const ANDY_FORMS_UI_SOURCE = String.raw`
const italian = String(document.documentElement.lang || "it").toLowerCase().indexOf("it") === 0;
const TEXT = italian ? {
  unavailable: "Il servizio del modulo non è disponibile.",
  incomplete: "Completa i campi obbligatori prima di continuare.",
  failed: "Non è stato possibile inviare il modulo. Riprova.",
} : {
  unavailable: "The form service is not available.",
  incomplete: "Fill in the required fields before continuing.",
  failed: "The form could not be sent. Please try again.",
};
// On a phone the status line is often below the fold: bring it into view when it changes.
const showStatus = (form, message) => {
  const node = form.querySelector(".pf-form__status");
  if (!node) return;
  node.textContent = message;
  if (message && typeof node.scrollIntoView === "function") {
    try { node.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) { node.scrollIntoView(false); }
  }
};
core.registerModule({
  id: "forms-ui",
  mount() {
    const formsConfig = core.config().forms;
    if (!formsConfig || !formsConfig.enabled) return;
    document.querySelectorAll("form[data-pf-form-runtime='service-manifest-v1']").forEach((form) => {
      // A property, not the data-pf-mounted attribute: an attribute survives in a saved copy of a
      // mounted page and made the runtime skip a form it had never bound (2026-12-07).
      if (form.__andyFormMounted) return;
      const definition = formsConfig.definitions.find((item) => item.id === form.dataset.pfFormId);
      const adapter = core.getAdapter(formsConfig.mode);
      if (!definition || !adapter) {
        showStatus(form, TEXT.unavailable);
        return;
      }
      form.__andyFormMounted = true;
      form.dataset.pfMounted = "true";
      const steps = Array.from(form.querySelectorAll("[data-pf-step]"));
      let currentStep = 0;
      const showStep = (index, focus) => {
        currentStep = Math.max(0, Math.min(index, steps.length - 1));
        steps.forEach((step, stepIndex) => { step.hidden = stepIndex !== currentStep; });
        const progress = form.querySelector("[data-pf-step-current]");
        if (progress) progress.textContent = String(currentStep + 1);
        if (!focus || !steps[currentStep]) return;
        // A new step starts at its first field, with the top of the form in view.
        if (typeof form.scrollIntoView === "function") {
          try { form.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (_) { form.scrollIntoView(true); }
        }
        const first = steps[currentStep].querySelector("input:not([type='hidden']), select, textarea");
        if (first && typeof first.focus === "function") { try { first.focus({ preventScroll: true }); } catch (_) { first.focus(); } }
      };
      const validateStep = () => {
        const fields = Array.from((steps[currentStep] && steps[currentStep].querySelectorAll("input, select, textarea")) || []);
        const invalid = fields.find((field) => !field.checkValidity());
        if (invalid) {
          invalid.reportValidity();
          showStatus(form, TEXT.incomplete);
          return false;
        }
        showStatus(form, "");
        return true;
      };
      form.addEventListener("click", (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest("[data-pf-next]")) {
          if (validateStep()) showStep(currentStep + 1, true);
        } else if (target.closest("[data-pf-back]")) {
          showStep(currentStep - 1, true);
        }
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!validateStep() || !form.checkValidity()) {
          form.reportValidity();
          return;
        }
        Promise.resolve(adapter.deliver({
          form,
          definition,
          values: new FormData(form),
          settings: formsConfig,
          showStatus: (message) => showStatus(form, message),
          emit: core.emit,
        })).catch(() => showStatus(form, TEXT.failed));
      });
      showStep(0);
      core.emit("pf:form-mounted", { formId: definition.id, mode: formsConfig.mode }, false);
    });
  },
});
`;

export const ANDY_FORMS_MAILTO_SOURCE = String.raw`
const encodeHeader = (value) => encodeURIComponent(String(value).replace(/[\r\n]+/g, " ").trim());
const encodeBody = (value) => encodeURIComponent(String(value).replace(/\r?\n/g, "\r\n"));
const renderManualCopy = (form, body) => {
  let box = form.querySelector("[data-pf-manual-copy]");
  if (!box) {
    box = document.createElement("div");
    box.className = "pf-form__manual-copy";
    box.setAttribute("data-pf-manual-copy", "true");
    const label = document.createElement("p");
    label.textContent = "Copia questo riepilogo nella tua app email:";
    const textarea = document.createElement("textarea");
    textarea.readOnly = true;
    textarea.rows = 8;
    box.append(label, textarea);
    form.append(box);
  }
  const textarea = box.querySelector("textarea");
  if (textarea) {
    textarea.value = body;
    textarea.focus();
    textarea.select();
  }
};
core.registerAdapter("mailto", {
  async deliver(context) {
    const definition = context.definition;
    const lines = definition.fields.map((field) => {
      const raw = field.type === "checkbox"
        ? (context.values.has(field.id) ? "Sì" : "No")
        : (context.values.get(field.id) || "");
      const value = String(raw).trim();
      return value ? field.label + ": " + value : "";
    }).filter(Boolean);
    const body = lines.join("\r\n");
    const uri = "mailto:" + context.settings.recipientEmail
      + "?subject=" + encodeHeader(definition.title)
      + "&body=" + encodeBody(body);
    const maxChars = context.settings.mailtoMaxUriChars || 1800;
    if (uri.length > maxChars) {
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(body);
          copied = true;
        }
      } catch (_) {
        copied = false;
      }
      if (copied) context.showStatus("Il riepilogo è stato copiato. Incollalo nella tua app email.");
      else {
        renderManualCopy(context.form, body);
        context.showStatus("Il riepilogo è troppo lungo per aprire una bozza affidabile. Copialo manualmente.");
      }
      context.emit("pf:mailto-fallback", {
        formId: definition.id,
        mode: "mailto",
        reason: "uri-too-long",
        copyStatus: copied ? "copied" : "manual",
        uriLength: uri.length,
      }, false);
      return;
    }
    context.showStatus("Richiesta di apertura della bozza inviata. Verifica la tua app email prima di inviare.");
    const shouldOpen = context.emit("pf:mailto", {
      formId: definition.id,
      mode: "mailto",
      status: "draft-requested",
      uriLength: uri.length,
    }, true);
    if (shouldOpen) window.location.assign(uri);
  },
});
`;

/**
 * Capture adapter: posts the declared fields, as JSON, through the `forms` transport. The
 * platform transport — registered here, because it is the capture delivery of a published site —
 * sends to the same-origin path the platform wrote into the config at publish time
 * (`/p/{publishId}/_pf/forms/{formId}/submit`). Preview and ZIP have no submit URL: the form then
 * says so and sends nothing — it never pretends to have saved. A future transport (the export
 * kit's local server) only has to implement `canSubmit` and `submit`. Events carry ids and
 * outcomes, never submitted values.
 */
export const ANDY_FORMS_CAPTURE_SOURCE = String.raw`
const italian = String(document.documentElement.lang || "it").toLowerCase().indexOf("it") === 0;
const MESSAGES = italian ? {
  unavailable: "Questo modulo salva i dati solo sul sito pubblicato. In anteprima l'invio non è attivo: nessun dato è stato inviato.",
  kitUnavailable: "Questo modulo salva i dati solo sul sito pubblicato o con il server incluso nell'export: nessun dato è stato inviato.",
  sending: "Invio in corso…",
  success: "Grazie, il modulo è stato inviato.",
  invalid: "Alcuni campi non sono validi. Controlla i campi evidenziati e riprova.",
  rateLimited: "Troppi invii in poco tempo. Attendi qualche minuto e riprova.",
  failed: "Invio non riuscito: i dati non sono stati salvati. Riprova più tardi.",
  full: "Questo modulo al momento non accetta altri invii: i dati non sono stati salvati. Contatta il sito in un altro modo.",
  offline: "Sei offline: i dati non sono stati inviati. Restano nel modulo, riprova quando torna la connessione.",
  timeout: "La connessione è troppo lenta: non sappiamo se l'invio è arrivato. Controlla la connessione e riprova.",
} : {
  unavailable: "This form saves data only on the published site. In preview sending is disabled: nothing was sent.",
  kitUnavailable: "This form saves data only on the published site or with the server included in the export: nothing was sent.",
  sending: "Sending…",
  success: "Thank you, the form has been sent.",
  invalid: "Some fields are not valid. Check the highlighted fields and try again.",
  rateLimited: "Too many submissions in a short time. Wait a few minutes and try again.",
  failed: "Sending failed: your data was not saved. Please try again later.",
  full: "This form is not accepting more submissions right now: your data was not saved. Please contact the site another way.",
  offline: "You are offline: nothing was sent. Your answers are still in the form, try again when you are back online.",
  timeout: "The connection is too slow: we cannot tell whether it arrived. Check your connection and try again.",
};
const SUBMIT_TIMEOUT_MS = 20000;
const setState = (form, state) => { form.setAttribute("data-pf-state", state); };
const setBusy = (form, busy) => {
  form.setAttribute("aria-busy", busy ? "true" : "false");
  form.querySelectorAll("button[type='submit']").forEach((button) => { button.disabled = busy; });
};
const clearInvalid = (form) => {
  form.querySelectorAll("[aria-invalid='true']").forEach((node) => node.removeAttribute("aria-invalid"));
};
const markInvalid = (form, issues) => {
  let first = null;
  (Array.isArray(issues) ? issues : []).forEach((issue) => {
    if (!issue || typeof issue.field !== "string" || !/^[a-z0-9-]+$/.test(issue.field)) return;
    form.querySelectorAll("[name='" + issue.field + "']").forEach((node) => {
      node.setAttribute("aria-invalid", "true");
      if (!first && !node.closest("[hidden]")) first = node;
    });
  });
  if (first && typeof first.focus === "function") first.focus();
};
const submitUrlOf = (settings, formId) => {
  const urls = settings && settings.submitUrls;
  const url = urls && typeof urls === "object" ? urls[formId] : undefined;
  return typeof url === "string" && url.indexOf("/p/") === 0 ? url : null;
};
core.registerTransport("forms", "platform", {
  canSubmit(formId, settings) { return submitUrlOf(settings, formId) !== null; },
  submit(formId, body, settings, signal) {
    return fetch(submitUrlOf(settings, formId), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: signal,
    });
  },
});
const unavailableText = () => (core.config().transport === "kit" ? MESSAGES.kitUnavailable : MESSAGES.unavailable);
// A transport that has to find out first whether it can submit (the export kit probing for its
// server) exposes a "ready" promise; everything else is decided synchronously.
const whenReady = (transport) => (transport && transport.ready && typeof transport.ready.then === "function"
  ? transport.ready.then(() => transport, () => transport)
  : Promise.resolve(transport));
// Without a way to submit (preview, ZIP without its server) the notice is shown up front, not only after a click.
core.registerModule({
  id: "forms-capture",
  mount() {
    const formsConfig = core.config().forms;
    if (!formsConfig || formsConfig.mode !== "capture") return;
    whenReady(core.transport("forms")).then((transport) => {
      document.querySelectorAll("form[data-pf-form-runtime='service-manifest-v1']").forEach((form) => {
        if (transport && transport.canSubmit(form.dataset.pfFormId, formsConfig)) return;
        setState(form, "unavailable");
        const status = form.querySelector(".pf-form__status");
        if (status) status.textContent = unavailableText();
      });
    });
  },
});
core.registerAdapter("capture", {
  async deliver(context) {
    const form = context.form;
    const definition = context.definition;
    const emit = (status, extra) => context.emit("pf:form-capture", Object.assign({ formId: definition.id, mode: "capture", status: status }, extra || {}), false);
    try {
      const transport = await whenReady(core.transport("forms"));
      if (!transport || !transport.canSubmit(definition.id, context.settings)) {
        setState(form, "unavailable");
        context.showStatus(unavailableText());
        core.refuse("forms", "submit", "FORMS_UNAVAILABLE");
        emit("unavailable");
        return;
      }
      if (form.getAttribute("aria-busy") === "true") return;
      clearInvalid(form);
      const fields = {};
      definition.fields.forEach((field) => {
        if (field.type === "checkbox") {
          fields[field.id] = context.values.has(field.id);
          return;
        }
        const raw = context.values.get(field.id);
        if (typeof raw === "string" && raw.trim() !== "") fields[field.id] = raw;
      });
      const body = { fields: fields };
      const honeypot = context.values.get("pf_hp");
      if (typeof honeypot === "string" && honeypot !== "") body.hp = honeypot;

      // navigator.onLine is not asked before sending: a browser can report "offline" while the
      // network works (production, 2026-12-07: Chrome on macOS behind a VPN said onLine=false and the
      // form refused to send a submission the server would have stored). It only names the cause of
      // a request that actually failed.
      setBusy(form, true);
      setState(form, "sending");
      context.showStatus(MESSAGES.sending);
      let response = null;
      let timedOut = false;
      // A phone on a weak network must not stay "sending" forever.
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => { timedOut = true; controller.abort(); }, SUBMIT_TIMEOUT_MS) : null;
      try {
        response = await transport.submit(definition.id, body, context.settings, controller ? controller.signal : undefined);
      } catch (_) {
        response = null;
      } finally {
        if (timer) clearTimeout(timer);
      }
      setBusy(form, false);
      if (!response && timedOut) {
        setState(form, "error");
        context.showStatus(MESSAGES.timeout);
        emit("failed", { httpStatus: 0, reason: "timeout" });
        return;
      }
      if (!response && typeof navigator !== "undefined" && navigator.onLine === false) {
        setState(form, "error");
        context.showStatus(MESSAGES.offline);
        emit("failed", { httpStatus: 0, reason: "offline" });
        return;
      }

      if (response && (response.status === 201 || response.status === 202)) {
        form.reset();
        setState(form, "success");
        context.showStatus(definition.successMessage || MESSAGES.success);
        emit("stored");
        return;
      }
      setState(form, "error");
      if (response && response.status === 400) {
        let payload = null;
        try { payload = await response.json(); } catch (_) { payload = null; }
        markInvalid(form, payload && payload.issues);
        context.showStatus(MESSAGES.invalid);
      } else if (response && response.status === 429) {
        context.showStatus(MESSAGES.rateLimited);
      } else if (response && response.status === 507) {
        context.showStatus(MESSAGES.full);
      } else {
        context.showStatus(MESSAGES.failed);
      }
      emit("failed", { httpStatus: response ? response.status : 0 });
    } catch (_) {
      setBusy(form, false);
      setState(form, "error");
      context.showStatus(MESSAGES.failed);
      emit("failed", { httpStatus: 0 });
    }
  },
});
`;
