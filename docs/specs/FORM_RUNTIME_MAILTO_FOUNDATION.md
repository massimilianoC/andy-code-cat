# Declarative Form Runtime — mailto v1 definitive specification

Status: implemented and covered by an isolated browser E2E. The mailto hand-off is one of two form
modes; the default mode, `capture` (stored for the owner, e-mailed through an outbox), is specified
in [FORMS_CAPTURE.md](FORMS_CAPTURE.md).

## Architectural decision

The feature is split into four independently versioned concerns:

1. `service-manifest-v1` is the immutable, declarative artifact contract emitted by the LLM.
2. `Project.serviceConfig.forms` is private owner configuration protected by JWT and the project
   sandbox.
3. `runtime-plan-v1` is the public, non-secret list of exact allowlisted assets, versions,
   dependencies and SHA-256 content hashes.
4. `prepareArtifactServices()` resolves the adapter and platform registry at the delivery
   boundary: preview response, thumbnail, publish, or ZIP export.

Snapshots store the original HTML slot plus manifest, never the compiled runtime or recipient.
This preserves snapshot immutability, avoids leaking owner configuration into prompting, and lets
an owner change the recipient or privacy notice without another LLM generation.

## Prompt layer ownership

- **Layer V — Service contract** is deterministic and non-editable. It owns the slot protocol,
  the manifest envelope, allowed field types, cardinality, and the prohibition on endpoints,
  recipients, secrets, and custom submission code.
- **Layer S — Template skills** owns form craft: field minimisation, labels, autocomplete,
  accessibility, and UX review. It must not restate or redefine the structural protocol.
- **Layer Q — Focused edit protocol** owns focused element/selection instructions and focused
  governance. It is composed and traced before provider send, never appended through a hidden
  route path.
- The provider structured-output schema uses the same full contract exported by
  `packages/contracts/src/serviceManifest.ts`.

Layer V is active for the `form` preset or whenever the project form capability is enabled. Its
source is visible in the normal prompt trace. There is no second hidden prompt path.

## Contracts and limits

- Up to 5 forms per artifact, 5 steps per form, 5 fields per step, and 20 fields per form.
- IDs are lowercase kebab-case and unique at their relevant scope.
- Supported v1 fields: text, email, tel, textarea, number, select, radio, checkbox, date, time,
  URL, and hidden context.
- Select/radio options are bounded and strict.
- A form requires exactly one empty `data-andy-form='<id>'` slot (`data-pf-form-id` still read).

**Strict instructions, lenient reading (owner, 2026-12-04).** The prompt teaches the exact shape;
the reader (`parseServiceManifest` in contracts) repairs what a weaker model gets wrong when the
intent is unambiguous, so a declared form is not lost:

- `applyFormAliases`: known key aliases renamed (`name`/`key` → `id`, `fieldType` → `type`,
  `choices` → `options`, `submit` → `submitLabel`…), keys the contract does not have dropped,
  fields given without a step wrapped in one, `"true"`/`"false"` read as booleans, a missing
  `required` read as false, string options read as value/label pairs, a missing `dataCategory`
  taken from the field type, `privacyNoticeRef` filled in (its only value), a missing version
  inferred, a missing `purposeKey` taken from the form id.
- `normalizeFormEnums`: kind, type and category synonyms; ids and `purposeKey` in another case
  style as kebab-case (`customer_contact` → `customer-contact`); choices on a free-text field make
  it a select.
- `alignFormSlots`: a form whose id no slot names takes, in order, an empty slot that names no
  form, and the slot is renamed to the form id (applied by the parser and again by the compiler).
- `normalizeSiteDataFields` (2026-12-07): the fields of data collections read the same way — a
  missing `indexed` or `required` is false, `"true"`/`"false"` are booleans, a missing
  `options`/`collection` is absent, type synonyms (`string` → `text`, `integer` → `number`,
  `link` → `url`, `select` → `enum`…) are mapped. Ids, labels and seed values are never changed.
- Forms and collections are independent: when the manifest as a whole is refused, each part is
  validated alone and the valid one is kept; the refused part's issues (`forms.…`/`collections.…`)
  go to the notification ("Modulo non valido" / "Raccolta dati non valida") and to the version's
  `metadata.serviceManifestIssues`, which the next turn hands to the model (FOCUSED_EDIT_SPEC.md,
  "Platform services in the context"). Production, 2026-12-07: a collection whose fields left out
  `indexed` dropped a valid contact form twice.
- Texts are never invented: a form without its labels, submit label or success message is still
  refused, with the reason in the "Modulo non valido" notification.
- Artifact generation sends no provider-side JSON schema (`structuredOutputMode` exists in
  chatRequestAdapter but no generation passes it), so this reader is the only enforcement of the
  shape, for every model.
- Project settings accept only `mode: "mailto"`, a valid recipient, and an HTTPS privacy notice.

## Deterministic runtime behaviour

- The compiler fails closed with `422` when a declared slot is absent or duplicated.
- Platform behaviour ships as separate core, config, forms UI and mailto scripts. It is never
  concatenated into generated `artifacts.js` or published `script.js`.
- The delivery boundary strips only a complete, fingerprinted legacy `form-runtime-v1` suffix
  previously appended to `artifacts.js`; incomplete, embedded or unrelated project code is kept.
- Generated JavaScript is parsed without execution and invalid code is blocked before activation,
  publish, and ZIP export with an actionable `422` diagnostic.
- Multi-step forms render as accessible fieldsets with Back/Continue navigation.
- Native field constraints are checked before advancing and before delivery.
- Submission builds a local `mailto:` draft; values are not sent to or persisted by the API.
- The runtime reports only that draft opening was requested, never that a client opened or sent it.
- Long payloads are copied locally when possible; failed clipboard access renders a manual-copy
  field instead of claiming success.
- `pf:mailto` is cancelable but PII-free. It exposes form ID, mode, status and URI length, never
  submitted values, recipient, or the complete URI; preventing it suppresses protocol navigation.

## Owner UI

Configuration lives in a collapsible **Operational forms** panel inside the existing project
configuration dialog. It is not a permanent workspace code/preview tab: it is operational owner
configuration, not an LLM artifact editor or a required generation step.

## Security and forward compatibility

- `GET/PUT /v1/projects/:projectId/services/forms` require access JWT, `x-project-id`, and owner
  binding through the existing double sandbox.
- The LLM never receives recipient or privacy contact values.
- No anonymous public endpoint, SMTP relay, capture database, webhook, or arbitrary URL is
  enabled by the mailto mode. The `capture` mode, its public submit path and `form_submissions`
  are specified in [Forms Capture](FORMS_CAPTURE.md).
- Future `smtp`, `capture`, or external adapters must implement the typed delivery interface and be
  registered explicitly in the application layer; they also require a hardened public router.
  They must not change the manifest into executable instructions or
  silently fall back to mailto.

## Acceptance and E2E

`tests/e2e/form-runtime.spec.ts` proves the owner and cross-tenant API boundary, Layer V trace,
snapshot creation, runtime recompilation after a recipient change, PII-free events, separate
published/ZIP runtime files, generated-JS isolation, and activation/publish syntax gates.

The isolated stack is `tests/e2e/docker-compose.form-runtime.yml`. It uses unique container names,
port `4100`, and tmpfs storage, so it does not touch either canonical MongoDB storage strategy.
Run it only after checking the active containers:

```powershell
docker ps --format '{{.Names}}'
docker compose -f tests/e2e/docker-compose.form-runtime.yml up -d --build
$env:E2E_API_URL='http://localhost:4100'
$env:E2E_BASE_URL='http://localhost:4100'
npx playwright test tests/e2e/form-runtime.spec.ts --project=chromium
```

Stop/remove only the three `andy-code-cat-forms-e2e-*` containers when finished. Never use the
canonical dev/deploy compose file for this scenario while another stack is live.
