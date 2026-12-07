import { alignFormSlots, FORM_HONEYPOT_FIELD, stripPlatformDelivery } from "@andy-code-cat/contracts";
import { usesPlatformPrivacyNotice } from "./defaultFormSettings";
import type { AndyFormsRuntimeConfig, FormDefinitionV1, FormFieldV1, ProjectFormSettingsInput, ServiceManifestV1 } from "@andy-code-cat/contracts";
import type {
    FormRuntimeAdapter,
    FormRuntimeArtifacts,
    FormRuntimeContext,
    FormRuntimeMarkupResult,
} from "./FormRuntimeAdapter";

type MailtoFormSettings = Extract<ProjectFormSettingsInput, { mode: "mailto" }>;
type CaptureFormSettings = Extract<ProjectFormSettingsInput, { mode: "capture" }>;
export type { FormRuntimeArtifacts, FormRuntimeMarkupResult } from "./FormRuntimeAdapter";

const RUNTIME_MARKER = "data-pf-form-runtime=\"service-manifest-v1\"";
const LEGACY_MAILTO_RUNTIME_START = "\n;(() => {\n  const config = {\"version\":\"form-runtime-v1\",\"mode\":\"mailto\",\"recipientEmail\":";
const LEGACY_MAILTO_RUNTIME_FINGERPRINTS = [
    "document.querySelectorAll(\"form[data-pf-form-runtime='service-manifest-v1']\")",
    "form.dataset.pfMounted = \"true\"",
    "window.location.assign(uri)",
] as const;

/**
 * Removes only the complete platform-owned mailto runtime appended by the v1
 * compiler. It deliberately requires the historic header, multiple body
 * fingerprints and an end-of-file closure so generated project code is not
 * modified by a broad text search.
 */
export function stripLegacyConcatenatedMailtoRuntime(js: string): string {
    const start = Math.max(
        js.lastIndexOf(LEGACY_MAILTO_RUNTIME_START),
        js.lastIndexOf(LEGACY_MAILTO_RUNTIME_START.replace(/\n/g, "\r\n")),
    );
    if (start < 0) return js;

    const suffix = js.slice(start);
    if (!suffix.trimEnd().endsWith("})();")) return js;
    if (!LEGACY_MAILTO_RUNTIME_FINGERPRINTS.every((fingerprint) => suffix.includes(fingerprint))) return js;

    return js.slice(0, start).trimEnd();
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
    }[character]!));
}

/**
 * Phone-friendly defaults by field type: the right keyboard (`inputmode`), autofill when the model
 * gave no `autocomplete`, and no autocorrect on addresses. A model-provided value always wins.
 */
const FIELD_INPUT_DEFAULTS: Partial<Record<FormFieldV1["type"], { inputmode?: string; autocomplete?: string; extra?: string }>> = {
    email: { inputmode: "email", autocomplete: "email", extra: "autocapitalize='off' spellcheck='false'" },
    tel: { inputmode: "tel", autocomplete: "tel" },
    number: { inputmode: "decimal" },
    url: { inputmode: "url", autocomplete: "url", extra: "autocapitalize='off' spellcheck='false'" },
};

function renderField(field: FormFieldV1, formId: string): string {
    const id = `pf-${formId}-${field.id}`;
    const required = field.required ? " required" : "";
    const describedBy = field.description ? ` aria-describedby='${id}-description'` : "";
    const description = field.description ? `<p id='${id}-description' class='pf-form__description'>${escapeHtml(field.description)}</p>` : "";
    const label = `<label class='pf-form__label' for='${id}'>${escapeHtml(field.label)}${field.required ? " <span aria-hidden='true'>*</span>" : ""}</label>`;
    const attributes = [
        `id='${id}'`, `name='${escapeHtml(field.id)}'`, `data-pf-field='${escapeHtml(field.id)}'`,
        (field.autocomplete ?? FIELD_INPUT_DEFAULTS[field.type]?.autocomplete)
            ? `autocomplete='${escapeHtml(field.autocomplete ?? FIELD_INPUT_DEFAULTS[field.type]!.autocomplete!)}'` : "",
        FIELD_INPUT_DEFAULTS[field.type]?.inputmode ? `inputmode='${FIELD_INPUT_DEFAULTS[field.type]!.inputmode}'` : "",
        FIELD_INPUT_DEFAULTS[field.type]?.extra ?? "",
        field.placeholder ? `placeholder='${escapeHtml(field.placeholder)}'` : "",
        field.minLength !== undefined ? `minlength='${field.minLength}'` : "",
        field.maxLength !== undefined ? `maxlength='${field.maxLength}'` : "",
        field.min !== undefined ? `min='${field.min}'` : "",
        field.max !== undefined ? `max='${field.max}'` : "",
        describedBy,
        required,
    ].filter(Boolean).join(" ");

    if (field.type === "hidden_context") {
        return `<input type='hidden' ${attributes} value=''>`;
    }
    if (field.type === "textarea") {
        return `<div class='pf-form__field'>${label}${description}<textarea ${attributes}></textarea></div>`;
    }
    if (field.type === "select") {
        const options = (field.options ?? []).map((option) => `<option value='${escapeHtml(option.value)}'>${escapeHtml(option.label)}</option>`).join("");
        return `<div class='pf-form__field'>${label}${description}<select ${attributes}><option value=''>Seleziona…</option>${options}</select></div>`;
    }
    if (field.type === "radio") {
        const options = (field.options ?? []).map((option, index) => {
            const optionId = `${id}-${index}`;
            return `<label class='pf-form__choice' for='${optionId}'><input id='${optionId}' type='radio' name='${escapeHtml(field.id)}' value='${escapeHtml(option.value)}'${required}> ${escapeHtml(option.label)}</label>`;
        }).join("");
        return `<fieldset class='pf-form__field'><legend>${escapeHtml(field.label)}</legend>${description}${options}</fieldset>`;
    }
    if (field.type === "checkbox") {
        return `<div class='pf-form__field'><label class='pf-form__choice' for='${id}'><input type='checkbox' ${attributes} value='true'> ${escapeHtml(field.label)}</label>${description}</div>`;
    }
    return `<div class='pf-form__field'>${label}${description}<input type='${field.type}' ${attributes}></div>`;
}

/**
 * The platform's policy (default): "the operator of the site", linked with the legal marker the
 * delivery turns into the site's policy address. A policy of the owner's own: their name and URL.
 */
function privacyLine(settings: ProjectFormSettingsInput): string {
    const notice = settings.privacyNotice;
    if (usesPlatformPrivacyNotice(notice)) {
        return "<p class='pf-form__privacy'>I dati inviati sono trattati dal gestore di questo sito secondo l'<a data-andy-legal='privacy'>informativa privacy</a>.</p>";
    }
    return `<p class='pf-form__privacy'>I dati saranno trattati da ${escapeHtml(notice.controllerName)} secondo la <a href='${escapeHtml(notice.url)}' target='_blank' rel='noopener noreferrer'>privacy policy</a>.</p>`;
}

function renderForm(form: FormDefinitionV1, settings: ProjectFormSettingsInput): string {
    const steps = form.steps.map((step, index) => {
        const fields = step.fields.map((field) => renderField(field, form.id)).join("");
        const isFirst = index === 0;
        const isLast = index === form.steps.length - 1;
        return `<fieldset class='pf-form__step' data-pf-step='${index}'${isFirst ? "" : " hidden"}>
    <legend>${escapeHtml(step.title)}</legend>
    ${step.description ? `<p class='pf-form__description'>${escapeHtml(step.description)}</p>` : ""}
    ${fields}
    <div class='pf-form__actions'>
      ${isFirst ? "" : "<button type='button' data-pf-back>Indietro</button>"}
      ${isLast ? `<button type='submit'>${escapeHtml(form.submitLabel)}</button>` : "<button type='button' data-pf-next>Continua</button>"}
    </div>
  </fieldset>`;
    }).join("");
    // method='post': if the runtime does not take the form over, a native submit must not put the
    // visitor's answers in the URL (and in every access log on the way).
    return `<form class='pf-form' ${RUNTIME_MARKER} data-pf-form-id='${escapeHtml(form.id)}' method='post' novalidate>
  <h2 class='pf-form__title'>${escapeHtml(form.title)}</h2>
  ${form.description ? `<p class='pf-form__intro'>${escapeHtml(form.description)}</p>` : ""}
  ${form.steps.length > 1 ? `<p class='pf-form__progress' aria-live='polite'>Passaggio <span data-pf-step-current>1</span> di ${form.steps.length}</p>` : ""}
  ${steps}
  ${settings.mode === "capture" ? HONEYPOT_MARKUP : ""}
  ${privacyLine(settings)}
  <p class='pf-form__status' aria-live='polite' role='status'></p>
</form>`;
}

/**
 * Capture only: an input people do not see or reach (off-screen, aria-hidden, no tab stop) and
 * bots tend to fill. The server answers a filled honeypot with 202 and stores nothing.
 * The hiding style is inline as well as in RUNTIME_CSS: an artifact whose stylesheet already
 * carries an older copy of the form CSS does not get RUNTIME_CSS appended again.
 */
const HONEYPOT_MARKUP = `<div class='pf-form__hp' aria-hidden='true' style='position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden'><label>Website<input type='text' name='${FORM_HONEYPOT_FIELD}' tabindex='-1' autocomplete='off' value=''></label></div>`;

/**
 * Phone layer of the form CSS, with its own marker so it also reaches artifacts whose stylesheet
 * already carries the base block: 16px inputs (iOS zooms into anything smaller), 44px touch
 * targets, full-width buttons on narrow screens, and visible success / error states.
 */
export const FORM_RUNTIME_MOBILE_CSS_MARKER = "/* pf-form-mobile-v1 */";
const RUNTIME_MOBILE_CSS = `
${FORM_RUNTIME_MOBILE_CSS_MARKER}
.pf-form input:not([type='checkbox']):not([type='radio']),.pf-form select,.pf-form textarea{font-size:max(16px,1em);min-height:44px;padding:.55rem .7rem}.pf-form textarea{min-height:7rem}.pf-form__choice{min-height:44px;align-items:center}.pf-form__choice input{width:1.25rem;height:1.25rem;margin-top:0}.pf-form__actions{flex-wrap:wrap}.pf-form__actions button{min-height:44px;padding:.6rem 1.2rem;font-size:max(16px,1em);touch-action:manipulation}.pf-form[data-pf-state='success'] .pf-form__status{opacity:1;font-weight:600}.pf-form[data-pf-state='error'] .pf-form__status{opacity:1;font-weight:600;color:#b91c1c}@media (max-width:480px){.pf-form__actions button{flex:1 1 100%}}
`;

function withMobileFormCss(css: string): string {
    return css.includes(FORM_RUNTIME_MOBILE_CSS_MARKER) ? css : `${css.trim()}\n${RUNTIME_MOBILE_CSS}`.trim();
}

const RUNTIME_CSS = `
.pf-form{display:grid;gap:1rem;max-width:42rem}.pf-form__step{display:grid;gap:1rem;border:0;padding:0;margin:0}.pf-form__step[hidden]{display:none}.pf-form__field{display:grid;gap:.4rem}.pf-form__label,.pf-form legend{font-weight:600}.pf-form input,.pf-form select,.pf-form textarea{width:100%;box-sizing:border-box}.pf-form__choice{display:flex;gap:.5rem;align-items:flex-start}.pf-form__choice input{width:auto;margin-top:.25rem}.pf-form__description,.pf-form__privacy,.pf-form__status,.pf-form__progress{margin:0;color:inherit;opacity:.8}.pf-form__actions{display:flex;gap:.75rem}.pf-form__actions button{cursor:pointer}.pf-form__manual-copy{display:grid;gap:.5rem}.pf-form__manual-copy textarea{width:100%;box-sizing:border-box}.pf-form__hp{position:absolute!important;left:-10000px!important;top:auto;width:1px;height:1px;overflow:hidden}.pf-form [aria-invalid='true']{outline:2px solid currentColor;outline-offset:2px}.pf-form[aria-busy='true']{opacity:.7}
`;

/**
 * The inverse of what the compiler adds to the css field: the platform's form stylesheet is
 * delivery, not source. Kept in a source, it froze that site on the old platform CSS forever (the
 * compiler adds its own only when `.pf-form{` is absent) — 2026-12-07, two visual-editor saves.
 */
export function stripPlatformFormCss(css: string): string {
    if (!css.includes(".pf-form")) return css;
    const next = css.replace(RUNTIME_MOBILE_CSS.trim(), "").replace(RUNTIME_CSS.trim(), "");
    return next === css ? css : next.replace(/\n{3,}/g, "\n\n").trim();
}

function publicDefinitions(manifest: ServiceManifestV1) {
    return manifest.forms.map((form) => ({
        id: form.id,
        title: form.title,
        successMessage: form.successMessage,
        fields: form.steps.flatMap((step) => step.fields).map((field) => ({
            id: field.id,
            label: field.label,
            type: field.type,
            required: field.required,
        })),
    }));
}

function buildMailtoPublicConfig(manifest: ServiceManifestV1, settings: MailtoFormSettings): AndyFormsRuntimeConfig {
    return {
        enabled: true,
        mode: "mailto",
        recipientEmail: settings.recipientEmail,
        mailtoMaxUriChars: 1800,
        definitions: publicDefinitions(manifest),
    };
}

/** Same-origin submit path of a published form (FORMS_CAPTURE.md). */
export function formCaptureSubmitPath(publishId: string, formId: string): string {
    return `/p/${publishId}/_pf/forms/${formId}/submit`;
}

/**
 * Capture config: no recipient, nothing secret. `submitUrls` exists only for a published site;
 * without it (preview, ZIP) the runtime says the form saves only on the published site.
 */
function buildCapturePublicConfig(manifest: ServiceManifestV1, context: FormRuntimeContext): AndyFormsRuntimeConfig {
    const publishId = context.publishId;
    return {
        enabled: true,
        mode: "capture",
        submitUrls: publishId
            ? Object.fromEntries(manifest.forms.map((form) => [form.id, formCaptureSubmitPath(publishId, form.id)]))
            : null,
        definitions: publicDefinitions(manifest),
    };
}

/**
 * Deterministically replaces declared slots with platform-rendered forms. It has no network
 * behaviour and is deliberately independent from Express, MongoDB, and React so the same result
 * can be used by preview, publish and ZIP. The delivery mode only chooses the browser module and
 * its public config; the platform runtime (andyRuntime in contracts) delivers both.
 *
 * The slot is `data-andy-form='id'` (taught since the platform runtime, P2) or the older
 * `data-pf-form-id='id'`, which versions generated before keep using.
 */
function compileFormMarkup(
    artifacts: FormRuntimeArtifacts,
    manifest: ServiceManifestV1 | undefined,
    settings: ProjectFormSettingsInput,
    buildPublicConfig: (manifest: ServiceManifestV1) => AndyFormsRuntimeConfig,
): FormRuntimeMarkupResult {
    if (!manifest || !settings.enabled) {
        return { artifacts: { ...artifacts }, compiledFormIds: [], formsConfig: null };
    }
    if (artifacts.html.includes(RUNTIME_MARKER)) {
        return {
            artifacts: { ...artifacts },
            compiledFormIds: manifest.forms.map((form) => form.id),
            formsConfig: buildPublicConfig(manifest),
        };
    }

    // A slot named differently from its form is paired with it rather than failing the delivery.
    let html = alignFormSlots(artifacts.html, manifest).html;
    const compiledFormIds: string[] = [];
    for (const form of manifest.forms) {
        const slotSource = `<([a-z][\\w-]*)([^>]*?)(?:data-andy-form|data-pf-form-id)=['\"]${form.id}['\"]([^>]*)>\\s*</\\1>`;
        const slots = html.match(new RegExp(slotSource, "gi")) ?? [];
        if (slots.length === 0) {
            throw Object.assign(new Error(`Form slot missing for service manifest form '${form.id}'`), { statusCode: 422 });
        }
        if (slots.length > 1) {
            throw Object.assign(new Error(`Form '${form.id}' has multiple slots; form instances are not supported in v1`), { statusCode: 422 });
        }
        // Rendered INSIDE the slot, which keeps its own tag, classes and data-pf-id: emptying the slot
        // gives back the source exactly (decompilePlatformForms), so source → delivery → source is
        // the identity. Replacing the slot lost its attributes on the way back.
        const rendered = renderForm(form, settings);
        html = html.replace(new RegExp(slotSource, "i"), (whole: string, tag: string) =>
            `${whole.slice(0, whole.indexOf(">") + 1)}${rendered}</${tag}>`);
        compiledFormIds.push(form.id);
    }

    return {
        artifacts: {
            html,
            css: withMobileFormCss(artifacts.css.includes(".pf-form{")
                ? artifacts.css
                : `${artifacts.css.trim()}\n${RUNTIME_CSS}`.trim()),
            // Generated JavaScript stays byte-separate from platform-owned runtime modules.
            js: artifacts.js,
        },
        compiledFormIds,
        formsConfig: buildPublicConfig(manifest),
    };
}

export const mailtoFormRuntimeAdapter: FormRuntimeAdapter<MailtoFormSettings> = {
    mode: "mailto",
    compileMarkup: (artifacts, manifest, settings) =>
        compileFormMarkup(artifacts, manifest, settings, (resolved) => buildMailtoPublicConfig(resolved, settings)),
};

export const captureFormRuntimeAdapter: FormRuntimeAdapter<CaptureFormSettings> = {
    mode: "capture",
    compileMarkup: (artifacts, manifest, settings, context) =>
        compileFormMarkup(artifacts, manifest, settings, (resolved) => buildCapturePublicConfig(resolved, context)),
};

/** The registered adapters: settings.mode selects exactly one; there is no fallback. */
function compileMarkupForSettings(
    artifacts: FormRuntimeArtifacts,
    manifest: ServiceManifestV1 | undefined,
    settings: ProjectFormSettingsInput,
    context: FormRuntimeContext,
): FormRuntimeMarkupResult {
    switch (settings.mode) {
        case "mailto": return mailtoFormRuntimeAdapter.compileMarkup(artifacts, manifest, settings, context);
        case "capture": return captureFormRuntimeAdapter.compileMarkup(artifacts, manifest, settings, context);
        default: {
            const mode = (settings as { mode?: unknown }).mode;
            throw Object.assign(new Error(`Unsupported form runtime mode '${String(mode)}'`), { statusCode: 422 });
        }
    }
}

/**
 * Compiles the owner's forms into the markup and returns the public forms config the runtime
 * needs. Delivering the runtime itself is `prepareArtifactServices` (one injection point).
 * Platform runtime tags already in the document — a compiled preview that came back, a legacy
 * `pf-*.v1.js` copy — are removed first.
 */
export function compileConfiguredForms(
    artifacts: FormRuntimeArtifacts,
    manifest: ServiceManifestV1 | undefined,
    settings: ProjectFormSettingsInput | undefined,
    context: FormRuntimeContext = {},
): FormRuntimeMarkupResult {
    // A compiled form stored in a version (a visual-editor save of the preview) goes back to its
    // slot, so it is rendered fresh from the manifest instead of being delivered as stored.
    const cleanArtifacts = {
        ...artifacts,
        html: stripPlatformDelivery(artifacts.html).html,
        js: stripLegacyConcatenatedMailtoRuntime(artifacts.js),
    };
    if (!settings) return { artifacts: cleanArtifacts, compiledFormIds: [], formsConfig: null };
    return compileMarkupForSettings(cleanArtifacts, manifest, settings, context);
}
