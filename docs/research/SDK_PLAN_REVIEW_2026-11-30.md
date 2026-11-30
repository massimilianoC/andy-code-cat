# Review of the `window.Andy` SDK plan against the owner decisions of 2026-11-30

Reviewed: `docs/research/ARTIFACT_PATTERNS_SDK_ANALYSIS_2026-11-30.md` ("the analysis") on
`develop@de5fb92`, against AGENTS.md (Rule Zero and corollaries), the AL spec, the shipped code and
the eight owner decisions. Read-only review: nothing in the repository was changed, no server was
contacted, no test was run. Line numbers are those of `develop@de5fb92`.

---

## 0. Sintesi per il proprietario (italiano)

1. **L'impianto del piano regge** (un solo `window.Andy`, marker dichiarativi, un registro unico), ma tre proposte contraddicono le decisioni di oggi.
2. **Form "non ancora attivo":** l'analisi pubblica il form con l'invio disabilitato; la decisione 1 lo vuole sempre attivo. Correzione: il publish viene rifiutato con un codice chiaro finché mancano nome e contatto del titolare.
3. **Layer V a tutti i preset**, non solo website/landing/form: sei dei form finti censiti stanno in progetti senza preset o con altri preset.
4. **AOS/Swiper/GLightbox:** l'analisi li toglie insieme; la decisione 2 li sostituisce uno alla volta. Tab, caroselli e contatori di piattaforma non sono giustificati dai numeri.
5. **Errori: tenere il modello già rilasciato** (promise rifiutata con `error.code`). Il modello `{ ok:false }` romperebbe in silenzio i giochi v3 che usano `load()`.
6. **Non salvare il `runtimePlan` nello snapshot:** dipende da impostazioni che cambiano. Va sul deployment (serve proposta AL); nello snapshot va solo un profilo immutabile dell'artifact (non serve).
7. **Email:** oggi non c'è codice di invio. Proposta: porta `EmailSender`, un solo adapter, coda persistente con tentativi limitati. Il dato è salvato per primo; se l'email non parte lo si vede nel pannello dati.
8. **La conferma al visitatore è il punto pericoloso** (spam relay): testo fisso, nessun contenuto altrui, limiti per indirizzo, lista di soppressione, solo su siti con origine propria. Slice separata, dopo l'email al titolare.
9. **Pagine legali:** file statici di piattaforma (`legal/privacy.html`, `cookies.html`, `terms.html`) generati al publish da modelli versionati più i fatti del sito; mai testo scritto dal modello.
10. **La dichiarazione "responsabile è il titolare dell'account" da sola non sposta la responsabilità:** serve una clausola DPA nei termini della piattaforma e una revisione legale prima del rilascio.
11. **Badge:** SDK, funzioni, "form attivi / non configurati", "da aggiornare" su entrambi gli scaffali; i vecchi artifact restano "legacy, non analizzati", senza migrazione.
12. **Rischi principali:** relay email; versioni miste quando si modifica un vecchio sito col nuovo contratto; generazioni pagate rifiutate al commit per uno slot mancante; publish e republish duplicati nel codice.
13. **Ordine consigliato:** P0 prompt → M1 profilo e scanner → P1 form attivi → L1 pagine legali → E1 email al titolare → R0/P2 core e bundle (proposta AL) → M2 badge → suoni, loop, best → `Andy.site` → componenti UI uno per volta → D3 → E2 conferma al visitatore.
14. **Cinque domande per te** in fondo (§9): identità pubblica del titolare, republish dei vecchi form finti, "best" fuori dall'Arcade, provider email, revisione legale.

---

## 1. Verdict

The architecture of the analysis holds: one global, a closed marker registry that also generates
the prompt text, one resolver shared by preview, publish and ZIP. The measurements behind it are
the right basis for prioritising. What does not hold is a set of specific proposals that predate
today's decisions or collide with code shipped in 2026.11.30.5. None of them invalidates the
direction; all of them change the content or the order of a slice.

Not verified in this review: the corpus numbers of the analysis (taken as given), the nginx
allow-list of the subdomain vhosts (not in the repository), how many projects store their own
`prePromptTemplate` (finding C-12), and whether `/p/{id}` without a trailing slash redirects
(relevant to relative `legal/` links, §6).

---

## 2. Coherence findings

Severity: **B** = blocks a slice as written, **M** = must be fixed inside the slice, **D** = doc drift.

### 2.1 Against the owner decisions

| # | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|
| C-1 | B | **"Form not yet active" contradicts decision 1.** The analysis publishes a declared form with a disabled submit and a notice. Decision 1: a form that is present is active. | analysis `:215-219`, `:512` | No inactive published state. Preview compiles the form in "preview: nothing is sent" mode; **publish refuses** (`FORMS_NOT_CONFIGURED`, 409, with the settings link) when the version declares a form and the project has no enabled form settings. After L1 the only missing input is the controller's name and contact. |
| C-2 | B | **Layer V only for website/landing/form leaves fake forms elsewhere.** Decision 1 says the LLM always gets the instruction. The corpus has custom forms in projects with no preset, `infographic`, `neutral`, `freerunner` (Appendix B rows 3, 13, 14, 20, 22, 38). | analysis `:211-214`; `systemPromptLayers.ts:237`; `ResolvePromptExecution.ts:404` | Layer V is unconditional: non-empty for every preset, wording "if the artifact contains a form…". This also removes the dependency of the prompt on a project setting, which is the cleaner Rule Zero shape. Update `PLATFORM_CAPABILITY_RUNTIME.md:127` and the "Prompt trace invariant" paragraph in the same change. |
| C-3 | B | **Removing AOS, Swiper and GLightbox in one step contradicts decision 2.** The proposed prompt block already says "Do not use AOS" and lists tabs, carousel, counters. | analysis `:430-432`, `:485`, `:515`; `GetLlmPromptConfig.ts:84-101`, `:146-148`, `:158` | One component per slice: the slice adds the registry entry and the prompt line and removes the CDN catalogue entry for that behaviour in the same commit. Drop from v1 what the corpus does not justify (tabs 1/69, carousel 2/69, counters 2–4/69). Swiper stays until a platform carousel is ready, if ever. |
| C-4 | B | **The `{ ok:false, code }` error model breaks shipped v3 games** (decision 7). `AndyArcade.load()` resolves the value or `null` and rejects on error; the proposed block makes it resolve `{ ok, value }`. Because `Andy.arcade` is the same object as `AndyArcade`, a v3 game running on the new runtime would treat the wrapper as its save data, silently. | analysis `:17-21`, `:299-301`, `:466`; `arcade.ts:406-425`, `:443-445`; `ProjectPreset.ts:304`; `ARCADE_SDK.md:88-92` | Keep the shipped model (see §2.4). |
| C-5 | M | **Legal pages "from `privacyNotice`" is too thin for decision 4**, and the schema forces an external HTTPS `url`. A platform-generated notice has no external URL before publish. | analysis `:174-177`; `forms.ts:5-10` | `privacyNotice` gains a `source`: `"platform"` (no url; rendered by the platform) or `"external"` (url required). Stored records without `source` are read as `"external"` in the repository mapper. Design in §6. |
| C-6 | M | **Q5 has no stated recommendation**, yet decision 6 accepts it "as recommended". The signature implies device-local best outside the shell; principle 4 of the same document says "no fallback to localStorage". | analysis `:127-129`, `:284-285`, `:546-548` | Owner question Q-3. Recommendation in §3, slice S1. |
| C-7 | M | **Publishing fake forms of old versions.** Decision 1 and decision 7 pull in opposite directions when an old snapshot with a custom fake form is republished. | — | A stored fact decides, not a flag: a version without `artifactProfile` (legacy) republishes with a warning; a version generated under the new contract that still contains an unmanaged `<form>` is refused at publish (`PUBLISH_UNMANAGED_FORM`). Owner question Q-2. |

### 2.2 Against Rule Zero, the AL spec and the existing specs

| # | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|
| C-8 | B | **Persisting `runtimePlan` in the snapshot contradicts the snapshot contract.** The plan depends on mutable owner settings and on the delivery target; snapshots store "the original HTML slot plus manifest, never the compiled runtime". | analysis `:381-385`; `FORM_RUNTIME_MAILTO_FOUNDATION.md` ("Snapshots store…"); `CommitArtifactVersion.ts:138-146`; `preview.ts:141-142` | Split in two: an immutable **artifact profile** derived only from artifacts + manifest goes in `snapshot.metadata` (no AL proposal); the **resolved runtime** goes on the deployment and the publish event (AL proposal, §4). |
| C-9 | B | **Registry in `apps/api` cannot serve the client-side injectors.** The workspace preview and the Arcade shell inject the runtime in the browser from `packages/contracts`; the form runtime is compiled by the API. A registry in the API application layer leaves two resolvers. | analysis `:368-370`; `buildPreviewDoc.ts:29`; `apps/web/app/arcade/page.tsx:304`; `PlatformRuntimeRegistry.ts:19-24` | The marker registry, the plan resolver and the module sources live in `packages/contracts` (or a new `packages/runtime`), pure and dependency-free; API (commit view, publish, ZIP) and web (live preview, shell) call the same function. A parity test compares the plan from both entry points for a fixture set. |
| C-10 | B | **Injection point.** Platform tags are inserted before `</body>`, i.e. after `script.js`. Fine while generated code never calls the runtime; wrong once `script.js` calls `Andy.*` at startup. The Arcade runtime is injected after `<head>` for this reason. | `PlatformRuntimeRegistry.ts:127-131`; `arcade.ts:504-510`; analysis `:338-339` | One injection point for the bundle: first element of `<head>`. Test: a fixture whose `script.js` reads `window.Andy.version` on its first line. |
| C-11 | B | **"Game presets always carry `arcade`, MarkerScanner replaces `usesArcadeSdk`"** drops the runtime for projects that reference `AndyArcade` without a game preset, and changes nothing for the substring problem. | analysis `:369`, `:380`; `arcade.ts:499-501` | Rule: module `arcade` when the preset is in `ARCADE_GAME_PRESET_IDS` **or** the parsed JS references the identifier `AndyArcade` / `Andy.arcade` (the syntax gate already parses the JS). Same rule everywhere, including the ZIP. |
| C-12 | M | **Layer E may be stored per project.** The CDN catalogue is the default `prePromptTemplate`; a project that stored its own copy keeps the AOS/Swiper text after the default changes, which yields two instructions for one behaviour. | `ResolvePromptExecution.ts` (`effectivePrePromptTemplate`); `GetLlmPromptConfig.ts:55-160` | Verify how many stored configs exist. If any: move the library catalogue out of the editable template into a platform-owned layer segment in the first UI-component slice, so that a stored template cannot carry platform contract text. |
| C-13 | M | **Commit-time compilation will start refusing paid generations.** Today `compileConfiguredForms` returns early without settings; once forms compile always, a manifest without its slot throws 422 inside `CommitArtifactVersion`, before the version is written. | `FormRuntimeCompiler.ts:310`, `:250`, `:253`; `CommitArtifactVersion.ts:140-146` | At commit, slot/manifest mismatches become diagnostics on the profile (`FORM_SLOT_MISSING`, `FORM_SLOT_DUPLICATED`) and the version is created; publish and ZIP keep refusing with 422. State this in the AL conformance note (AL-010 covers parse failure only). |
| C-14 | M | **`submitScore` outside the shell is silent** in the shipped SDK; the analysis maps it to `ANDY_UNAVAILABLE` but the function returns nothing. | `ARCADE_SDK.md:25-27`; `arcade.ts:430-434`; analysis `:352` | Keep the `void` signature (compatibility); the SDK emits `andy:refused` and one `console.info` per page. Same for a swallowed `.catch(() => {})` on saves: the SDK reports the refusal before rejecting. |
| C-15 | M | **Preview bridge for saves.** The analysis gives the workspace preview a bridge to the owner's state; the shipped spec rejects with `STATE_UNAVAILABLE` everywhere outside the shell. | analysis `:351`; `ARCADE_SDK.md:88-90` | Keep the shipped behaviour. A preview bridge is a new write path for `project_state` and is not needed by any slice below. |
| C-16 | M | **Who declares data collections.** The accepted spec says the model proposes collections in the manifest and the platform binds them; the analysis says the model sees only instances that already exist and must not invent one. A first generation of "a site with a blog" cannot work under the second rule. | `PROJECT_DATA_STORE.md:45-48`, `:202-217`; analysis `:248-250`, `:449` | Follow the spec: `service-manifest-v2` with an optional `collections` array of blueprint ids plus bounded custom fields; the owner approves at first publish; later turns get the "PROJECT DATA" block. `service-manifest-v1` requires `forms.min(1)` (`serviceManifest.ts:137-139`), so v2 must make `forms` optional. Old snapshots keep v1; the reader accepts both versions, the prompt teaches v2 only. |
| C-17 | D | **Two names for the same API**: `Andy.records.list("posts")` in the spec, `Andy.data.list` / `data-andy-list` in the analysis. | `PROJECT_DATA_STORE.md:198`; analysis `:140`, `:257` | Pick `data-andy-list` + `Andy.data`; fix the spec line in the D3 change. |
| C-18 | M | **Two marker prefixes in the new contract** (`data-pf-form-id` and `data-andy-*`). Not wrong, but the registry must know both, and must ignore `data-pf-id` (stable ids injected into every stored HTML) and `data-andy-arcade-runtime`. | `CommitArtifactVersion.ts:127`; `arcade.ts:505-506`; analysis `:208-209` | P1 keeps `data-pf-form-id` (no churn in the urgent slice). The rename to `data-andy-form` happens once, with the core rename in P2; the compiler keeps reading `data-pf-form-id` for stored versions, the prompt teaches one spelling. |
| C-19 | M | **Cookie page versus operator analytics.** The analysis puts cookie banners out of scope because no artifact sets cookies. Publish can inject GTM, GA and Matomo configured by the operator per preset. | analysis `:407-409`; `PublishProject.ts:175-197`, `:339-346` | The cookie page is rendered from deployment facts (which injections were applied, which third-party hosts the document loads). If an analytics injection is configured, the page says so; a consent component is a separate slice and, until it exists, the operator guide must say that analytics injection needs one. |
| C-20 | M | **Publish and republish are two copies of the same pipeline.** Every slice below (bundle, legal files, deployment runtime record) would have to be applied twice. | `PublishProject.ts:320-351` and `:420-451` | Slice R0: extract one `buildPublishFiles()` used by both, no behaviour change, parity test on the file map. Do it before P2. |
| C-21 | D | **Stale documents that the new slices would contradict.** | `CODE_AGENT_INDEX.md:46` ("do not add a public router, capture, SMTP…"); `FORM_RUNTIME_BAAS_IMPLEMENTATION_PLAN.md:890` (BYOK SMTP relay), `:1102-1108` (feature flags); `PLATFORM_CAPABILITY_RUNTIME.md:411` ("feature flag and rollback"); `ARCADE_SDK.md:3` (status names a feature branch); `docs/INDEX.md:79` (says v2) | Fix in the slice that touches the topic: E1 marks W6 of the BaaS plan superseded (platform sender, no relay mode, no flags) and updates the agent index; P2 fixes the runtime doc. |
| C-22 | D | **Line citations of the analysis drifted by one** after the D2 change (`ProjectPreset.ts:312/317/320/494-496/981` are now `:313/:318/:321/:495-497/:982`). | — | P0 should locate text by content, not by line. |
| C-23 | M | **Layer A and Layer E already disagree on AOS**: Layer A forbids scroll-reveal libraries unless a fallback exists, the catalogue recommends AOS. Decision 2 keeps AOS for now. | `systemPromptLayers.ts:312`; `GetLlmPromptConfig.ts:84-88`, `:158` | P0 makes them one instruction: AOS allowed only as the CSS+JS pair, content visible by default. |
| C-24 | M | **Template skills exist in several copies.** `game-input-and-loop.md` is in `seed-catalog/` and in four `by-template/` folders; `form-ux-validation.md` in two. | `docs/skills/template-skills/` | P0 edits all copies; a test asserts the copies are byte-identical and that the composed prompt has no contradictory pair. |
| C-25 | M | **`form-ux-validation` has more conflicts than the two lines cited**: "Final success state appears after valid submission" and "Backend-only behavior that cannot run in the static artifact" also push a client-side fake. | `form-ux-validation.md:10-11`, `:40`, `:47`; `ProjectPreset.ts:495`, `:497` | Rewrite the skill around the manifest: it advises on fields, steps and copy only. |
| C-26 | M | **Layer V sentence on `successMessage`** ("never claim that a message was sent or delivered") was written for mailto. With capture as default it should allow "your request was received" and still forbid "we e-mailed you". | `systemPromptLayers.ts:261` | Reword in P1. |
| C-27 | M | **Republish leaves stale runtime files** in the publish directory (files are written, never removed). Harmless today; with a hashed bundle name each republish adds a file. | `LocalFileStorage.ts:139-150` | Keep the previous bundle for one cycle (cached HTML may still reference it), remove older `pf-runtime.*` files; test on the directory listing. |

Not part of the plan but seen on the way: `CommitArtifactVersion.ts:18` imports `HttpError` from
`presentation/` inside the application layer, against the dependency direction in AGENTS.md.

### 2.3 What is coherent and should stay as proposed

- Declarative first, one global, registry that generates the prompt block (analysis §3.1, §4.1).
- `AndyArcade` as an alias of the same object, taught to games under that one name.
- Hash routing for pages (decision 3) and no-JS visibility of all sections.
- Transport chosen by the platform; scope always from the deployment or the JWT.
- Corpus scanner as a permanent gate.
- Q4, Q7, Q9 as decided.

### 2.4 Error model: keep promise rejection with `error.code`

Decision: asynchronous SDK operations **reject** with an `Error` carrying a `code` from a closed
list in `packages/contracts`; they never resolve a failure object.

Reasons:

1. It is shipped (2026.11.30.5), documented, and in the prompt of every game generated since
   ("end every call with `.catch`"). Changing the resolution shape of `load()` on a shared object
   corrupts existing games without an error.
2. A forgotten check on `{ ok:false }` is invisible. A forgotten `.catch` is an
   `unhandledrejection`, which the SDK can observe and report. The rejection model is the one that
   cannot fail silently.
3. It works unchanged with `await` + `try/catch`, which is what models write.

Harmonisation, to be written into ARCADE_SDK.md and the future SDK spec in P2:

- **One vocabulary, no translation table.** Codes keep the capability prefix the server already
  uses (`STATE_*`, later `DATA_*`, `SITE_*`, `SOUND_*`). The `ANDY_*` list of analysis §3.8 is
  dropped: mapping `STATE_REVISION_STALE` to `ANDY_STALE` creates two names for one refusal.
- Cross-cutting cases get one code each, used by every capability: `<CAP>_UNAVAILABLE` (not in
  this context or plan), `<CAP>_INVALID` (argument out of contract; also rejected, not thrown, so
  one handler covers everything).
- Synchronous operations do not throw: `Andy.site.go()` returns `false`.
- Every refusal, sync or async, emits `andy:refused` on `document` with `{ capability, op, code }`
  and is forwarded to the workspace inspector in preview. Values are never included.
- Fire-and-forget calls keep returning `undefined` (`submitScore`, `vibrate`).
- A contract test enumerates every public async method and asserts that a failure rejects with a
  code in the closed list.

---

## 3. Revised phase plan

Each slice is releasable on its own. "Gate" means a test that fails today or would fail on
regression; release gates of CLAUDE.md (unit suites, `tsc`, `gitflow:guard`,
`release:version:validate`, `guard:public-repo`) apply to every slice and are not repeated.
Risk tiers are those of AGENTS.md.

| # | Slice | Tier | AL proposal | Depends on |
|---|---|---|---|---|
| P0 | Prompt hygiene | material | no | — |
| M1 | Marker registry, scanner, artifact profile, "legacy" badge | material | no (AL-046 note) | — |
| P1 | Forms always declared, always active | critical | no (publish refusal is a gate, not a path) | M1 |
| L1 | Platform legal pages | critical | **yes** (AL-P, point d) | P1 |
| E1 | E-mail: port, outbox, notification to the owner | critical | no | P1, L1 |
| R0 | One publish pipeline (refactor) | material | no | — |
| P2 | Core `window.Andy`, single bundle, Arcade in the registry and in the ZIP | critical | **yes** (AL-P, a–c) | R0, M1 |
| M2 | Deployment runtime record, "update available" and form-state badges | material | covered by AL-P (a) | P2 |
| S1 | Sounds, `loop`, `best` | material | no | P2 |
| P4a | `Andy.site`: menu, sticky header, pages | material | no | P2 |
| P4b…n | UI components, one per slice | material | no | P2 |
| D3a | `records` for the owner (data panel) | critical | no | — |
| D3b | Manifest v2, public read, `Andy.data`, frozen copy in ZIP | critical | **yes** (AL-P, e) | P2, D3a, P4a |
| E2 | Confirmation to the visitor | critical | no | E1, per-site origins |
| E3 | Newsletter double opt-in | critical | no | E2 |

### P0 — Prompt hygiene (no runtime change)

Only contradictions that can be resolved without a capability that does not exist yet.

- Layer A (`systemPromptLayers.ts:315`, `:319`, `:320`): input and persistence rules defer to the
  format layer for Arcade presets ("for Arcade games the ARCADE SDK section governs controls and
  saves"); "never use localStorage" stays.
- Arcade module (`ProjectPreset.ts:318`): remove "NEW BEST … in localStorage"; the label compares
  with the best of the session in memory until `best()` exists (S1).
- `ProjectPreset.ts:982`: "state stays local; saves only through `AndyArcade.save`".
- Form preset (`ProjectPreset.ts:495`, `:497`) and `form-ux-validation.md`: remove client-side
  validation and "prototype without backend" (the form preset already gets Layer V).
- `game-input-and-loop.md:19`, `:23-24`, all five copies.
- AOS: one instruction across Layer A and Layer E (C-23).
- **Not in P0:** `systemPromptLayers.ts:282` ("forms validate and handle submit"). Until Layer V
  reaches every preset, removing it leaves forms unspecified; it changes in P1.

Acceptance and gates:
- `systemPromptComposer.ssot.test.ts` extended with a table of mutually exclusive phrase pairs,
  evaluated on the composed prompt of every preset with Layer S on; zero hits.
- Skill copies identical (C-24).
- Prompt trace shape unchanged (`layers[]` same ids and order).
- Presets reseeded on the deploy stack (`docs/runbooks/PRESET_RESEED.md`) — an operator step.

### M1 — Registry, scanner, artifact profile

- `AndyMarkerRegistry` in `packages/contracts`: markers, allowed values, capability, module,
  `since`, and a `taught` boolean (legacy spellings are known but not taught).
- `MarkerScanner` (pure, cheerio for HTML, the existing JS parser for identifiers).
- `describeArtifact()` called in `CommitArtifactVersion` next to the existing preparation
  (`:141`), result stored in `metadata.artifactProfile` through `CreatePreviewSnapshot`.
- Shelf badge "legacy / not analysed" for versions without a profile (§7).
- `scripts/artifact-corpus-report.ts` reuses the scanner (read-only).

Acceptance and gates:
- A client-supplied `artifactProfile` is ignored (same test shape as `contentHash`).
- Identical artifacts give an identical profile; the profile is not part of `contentHash`, so
  AL-045 no-op suppression still holds (test: re-commit of identical content creates no version).
- Every mutation kind of AL-007 yields a profile (chat, focused edit, WYSIWYG, code editor).
- Fixture corpus: one artifact per legacy shape of §5 scanned without throwing.

### P1 — Forms always declared, always active

- Layer V unconditional (C-2); `:282` rewritten; `successMessage` rule reworded (C-26).
- `compileConfiguredForms` compiles without settings in preview (`FormRuntimeCompiler.ts:310`):
  full form, notice "preview: nothing is sent".
- Commit-time mismatches become diagnostics (C-13).
- Publish and republish: version declares forms and project has no enabled settings →
  `409 FORMS_NOT_CONFIGURED`. New-contract version with an unmanaged `<form>` →
  `422 PUBLISH_UNMANAGED_FORM` (legacy versions: warning only, Q-2).
- Settings dialog: capture is the preselected mode.
- ZIP: unchanged (capture forms say they work only on the published site; the README lists it).

Acceptance and gates:
- Composed prompt of every preset contains Layer V; trace shows it.
- Fixture generation with slot + manifest and no settings: preview shows the compiled form;
  publish answers 409 with the code; after settings, publish succeeds and a submit stores one
  `form_submissions` document (`FormCaptureRuntime.test.ts` family).
- Legacy fixture with a fake form: commit, preview, republish and ZIP behave as before; the
  profile carries `FORM_UNMANAGED`.
- Corpus report on reference generations: zero submit handlers in new-contract versions.
- Docs: `PLATFORM_CAPABILITY_RUNTIME.md`, `FORM_RUNTIME_MAILTO_FOUNDATION.md` ("Layer V is active
  for…"), `FORMS_CAPTURE.md`.

### L1 — Platform legal pages

Design in §6. AL proposal point (d).

Acceptance and gates:
- Publish and ZIP contain `legal/privacy.html`, `legal/cookies.html`, `legal/terms.html`; pages
  render with scripts disabled.
- Rendering is a pure function: same facts + same template version → identical bytes.
- Missing controller identity → publish refused (`LEGAL_CONTROLLER_REQUIRED`); missing operator
  identity → page states it in plain words (Q-1 decides whether this also refuses).
- The form's privacy link points to the platform page when `privacyNotice.source = "platform"`;
  stored settings without `source` still validate and behave as before.
- A submission stores `privacyNoticeVersion = platform:<template>:<factsHash8>`.
- No model output can reach a legal page (test: manifest text with HTML is escaped; no field of
  the manifest is rendered outside the "data collected" table).
- Legal review of the Italian template recorded before release (human gate).

### E1 — E-mail to the owner

Design in §5.

Acceptance and gates:
- Submission answers 201 before any send; with the fake sender failing, the submission is stored,
  the outbox item ends `failed` after the bounded attempts, the owner sees it in the data panel
  and gets a system notification.
- Outbox documents carry `{ ownerUserId, projectId, formId }`; new suite in
  `capabilityScopeIsolation.test.ts`; project deletion purges them through the registry.
- No submitted value and no address in logs or error bodies (extend the existing console test).
- Header injection: CR/LF in any field never reaches a header (property test on the composer).
- Installation without mail credentials: settings API reports `mail: unavailable`, enabling
  notification is refused with `MAIL_NOT_CONFIGURED`, capture keeps working.
- Secret never in `process.env` dumps or logs (test: config object redacts; grep gate).

### R0 — One publish pipeline

Extract the shared body of publish and republish (C-20). Gate: for a fixture set, the file map and
the HTML produced before and after the refactor are byte-identical.

### P2 — Core, bundle, Arcade in the registry

- `window.Andy` core; `PageForgeRuntime` renamed in the same change (no generated code references
  it; published copies carry their own files).
- Plan resolver and module sources in `packages/contracts` (C-9); one injection point in `<head>` (C-10).
- Single bundle `pf-runtime.<hash12>.js` (+ `.css` when needed) in publish and ZIP; inline in
  `srcdoc` contexts.
- Arcade becomes a registry module, activated by preset or identifier reference (C-11);
  `usesArcadeSdk` and both inline injectors removed in the same change; ZIP includes it.
- `AndyArcade` stays frozen and additive; `Andy.arcade === AndyArcade`.
- Form slot spelling `data-andy-form` taught; `data-pf-form-id` still read (C-18).
- Error model of §2.4 written down; `andy:refused` implemented (C-14).

Acceptance and gates:
- Plan parity: same plan from the API and from the web entry point; same plan for preview,
  publish and ZIP of one version.
- **Arcade compatibility suite** (puppeteer or jsdom): fixture games for "no SDK", v1
  (`submitScore` only), v2 (`configure`, `fit`), v3 (`save/load/remove`) run on the new runtime;
  each API call behaves as its version documented.
- Message contract tests unchanged and green; `arcadeStickDirections` / `classifyArcadeGesture` parity.
- Published fixture works under `Content-Security-Policy: script-src 'self'` plus the approved CDNs.
- Weight budgets per module.
- Public path of forms pinned by a literal test: `POST /p/{publishId}/_pf/forms/{formId}/submit`,
  same envelope.

### M2 — Deployment runtime record and badges

`site_deployments.runtime` and the publish-history event (§7). Gates: republish updates the record;
a deployment published before M2 shows "published before runtime tracking"; the project list is
served with a bounded number of queries regardless of project count.

### S1 — Sounds, loop, best

- `sound` module: one catalogue in `packages/contracts`, synthesised with WebAudio, no files and
  no CDN. About 24 named sounds in families (`ui.*`, `move.*`, `reward.*`, `hit.*`, `state.*`)
  and 5 palettes (`retro`, `soft`, `arcade`, `scifi`, `organic`) that change waveform, envelope
  and pitch range of the same names.
- API: `AndyArcade.sound.theme("retro")` once; `AndyArcade.sfx("reward.coin", { pitch, volume })`.
  The prompt line is generated from the catalogue.
- An unknown name plays nothing, emits `andy:refused` (`SOUND_UNKNOWN`) and is a commit
  diagnostic when it is a string literal. No nearest-match substitution.
- Shell pause menu gets a mute switch (platform state, not game state).
- Same change removes the ZzFX and oscillator sentence (`ProjectPreset.ts:321`) and the hand-made
  accumulator sentence (`:313`) in favour of `loop`.
- The v2 behaviour that tracks and resumes every `AudioContext` a game creates **stays**: old
  games with their own audio depend on it.
- `best()` per Q-3.

Gates: catalogue ↔ prompt ↔ runtime alignment test; a legacy game with its own WebAudio still
unlocks audio on first input; `loop` stops on pause and on `visibilitychange`; budget ≤ 3 KB gzip.

### P4a — `Andy.site`

Menu toggle, sticky header, `data-andy-page` routing with `#/id`. Legal links are plain
`legal/*.html` links from L1 and need nothing from this slice.

Gates: DOM test per marker; with scripts off every page section is visible; back/forward; focus
and `aria-current`; in-page `#id` anchors still work; corpus: new-contract versions have zero
`href="#"` and every toggle has `aria-expanded`.

### P4b…n — UI components, one at a time

Order by measured use: reveal (replaces AOS for reveal), dialog, lightbox (replaces GLightbox),
current year. Each slice: component + registry entry + prompt line + removal of the competing
instruction + DOM test + no-JS test. `repairArtifactsForVisibility` rule R-1 (orphan AOS) stays:
old artifacts are still edited.

Gate for each: composed prompt contains exactly one instruction for the behaviour (phrase-pair
test from P0, extended).

### D3a / D3b — Records and site data

D3a is PROJECT_DATA_STORE D3 on the owner side only: `project_records`, blueprints, data panel
create/edit, isolation suite, quotas, purge. No public surface.

D3b: `service-manifest-v2` (C-16), owner approval of declared collections at publish, public read
on the gateway (`published` + `public` fields only), `data-andy-list` and `Andy.data`, preview
bridge with the owner's JWT, frozen copy in the ZIP with its export date (Q7).

Gates: drafts never returned (negative test on the public route); a list on an undeclared
instance is a diagnostic and renders the visible "not available" state; cross-project read fails;
vhost rule for the new route present in the install templates; ZIP list renders offline.

### E2 / E3

E2 after per-site origins are the norm for the site in question; E3 before any newsletter form is
allowed to send anything to a visitor. Designs in §5.

### AL-032 proposal "AL-P" — draft points

One proposal document under `docs/specs/`, linked from the AL spec, decided before P2 starts.

| Point | Rule touched | Today | Proposed | Value not available today |
|---|---|---|---|---|
| a | AL-021, AL-024 | deployment and publish event record the version id only | they also record the resolved runtime: SDK version, module ids, versions and hashes, capabilities, legal template version | "which runtime is live" is answerable from a stored record without re-running (Rule Zero point 5); enables Q4 warnings |
| b | AL-025 and the export/publish output | several `pf-*.v1.js` files, Arcade inline in `index.html` | one hashed bundle file, same in publish and ZIP | long-lived caching, CSP without inline script, one file to reason about |
| c | AL-025 | the ZIP never contains the Arcade runtime | the ZIP contains the bundle the plan requires | an exported game has touch controls and fit; today it silently degrades to keyboard |
| d | publish/export output | one HTML document plus assets | plus platform-owned `legal/*.html`, never part of a version | legal text readable without scripts and identical in every delivery |
| e | AL-025 | ZIP holds only the artifact (and opt-in data dump) | plus a frozen, dated copy of published public records when the plan includes `data` | an exported site shows its content offline instead of an empty list |

Explicitly **not** changed, to be stated in the proposal: versions stay immutable and store the
canonical artifact only; no new save path; `artifactProfile` is metadata written by the single
write path (AL-047) and declared once in contracts (AL-046).

---

## 4. Compatibility matrix

Legacy shapes that exist today:

- **L-site**: site with custom JS (fake form, own menu, AOS/Swiper/GLightbox, `href="#"`).
- **L-slot**: version with `data-pf-form-id` slot and `service-manifest-v1`.
- **L-pub-pf**: published copy carrying `pf-*.v1.js` and `window.PageForgeRuntime` (the analysis
  found none on the beta server; possible elsewhere).
- **G0**: game without the SDK (own input). **G1**: calls `submitScore` only. **G2**: uses
  `configure`/`fit`. **G3**: uses `save`/`load`/`remove`.
- **L-pub-game**: published game copy, with the runtime inlined at publish time or without it.

Invariant for every slice: **a published copy is never rewritten by a release.** Only an explicit
republish changes files on disk.

| Slice | Preview | Arcade shell | Published copy (untouched) | Republish | ZIP | Proof |
|---|---|---|---|---|---|---|
| P0 | no change | no change | no change | no change | no change | prompt tests only; no runtime file hash changes |
| M1 | no change; old versions show "legacy" | no change | no change | no change | no change | scanner fixtures; no write to existing snapshots (test: repository receives no update) |
| P1 | L-site unchanged (fake form still fake, now flagged). L-slot without settings now shows the compiled form with the preview notice (before: empty slot) | n/a | unchanged; submit route unchanged | L-site: allowed with warning. L-slot without settings: refused 409 (before: published with an empty slot) | L-slot: compiled form with the "published site only" notice | legacy fixtures through commit/preview/publish/ZIP; literal test on the submit path |
| L1 | no change | n/a | unchanged: no legal files appear | adds `legal/*`; nothing else in the document changes | adds `legal/*` | file-map diff test: only additions under `legal/` |
| E1 | no change | n/a | unchanged; a capture submit now also enqueues a notification when the owner enabled it | same | n/a | submit contract test unchanged; outbox off by default for existing settings (stored value absent = not enabled, shown in the dialog) |
| R0 | — | — | — | byte-identical output | — | golden file map |
| P2 | all games get the runtime from the registry; G0 gets none unless it references the identifier (same as today) | G0–G3 run on the current runtime as today | L-pub-pf keeps its own files and global; L-pub-game keeps its inline runtime or lack of it | new bundle replaces per-module files; G2/G3 get the current minor (Q4) | G1–G3 now include the runtime (touch works; saves reject `STATE_UNAVAILABLE`, already handled by `.catch`) | Arcade compatibility suite; plan parity; a frozen published-directory fixture served by the current API still submits a form |
| M2 | — | — | shown as "published before runtime tracking" | record written | — | list API test with mixed old/new deployments |
| S1 | G0–G3 keep their own audio; AudioContext unlock still applies | same | unchanged | G* unchanged in behaviour (new module only if `sfx` is referenced) | same | legacy audio fixture |
| P4a, P4b | L-site keeps its own menu, AOS, lightbox: no module is added when no marker is present | n/a | unchanged | unchanged output for L-site (no markers → same plan) | same | "no marker → plan unchanged" test on every L-site fixture |
| D3 | versions with manifest v1 read as before | n/a | unchanged | unchanged for v1 | unchanged for v1 | manifest reader test with v1 and v2 |

One case the matrix cannot make safe by construction: **an old version edited with a new chat
turn**. The model receives the new contract and an artifact written under the old one, and can
migrate half of it (a `data-andy-reveal` next to AOS, a slot next to a leftover handler). This is
acceptable only if modules tolerate their legacy counterpart on the same page and the profile
reports the mix. Tests: for each replaced behaviour, a fixture with both mechanisms present must
keep content visible and must not double-fire; the profile carries `MIXED_<BEHAVIOUR>`.

---

## 5. E-mail design

### 5.1 Principle

The submission is the record; e-mail is a notification about it. Capture stores first and answers
the visitor on the basis of the store alone. This is what makes "sending unavailable" compatible
with Rule Zero: nothing is substituted, the form does not claim delivery, and the state of each
notification is stored and shown.

This follows `PLATFORM_CAPABILITY_RUNTIME.md:316` (outbox with bounded retries) and replaces W6 of
the BaaS plan: no `relay` mode, no per-user SMTP profiles, no flags.

### 5.2 Layers

```text
domain/
  entities/MailOutboxItem.ts         id, scope {ownerUserId, projectId, formId}, submissionId,
                                     kind: "owner_notification" | "visitor_confirmation",
                                     recipientRef: "owner" | { fieldId },   // never an address
                                     templateId, templateVersion, status, attempts, nextAttemptAt,
                                     lastErrorCode, createdAt, sentAt
  repositories/MailOutboxRepository.ts
  repositories/MailSuppressionRepository.ts   keyed by HMAC(address)
  ports/EmailSender.ts               send(message): Promise<{ providerMessageId }>, typed errors
application/
  mail/EnqueueFormNotifications.ts   called by SubmitPublishedForm after the store succeeds
  mail/DeliverOutboxItem.ts          resolves recipient, checks suppression and limits, renders, sends
  mail/renderFormNotification.ts     pure; fixed templates, it/en
  mail/RecordMailFeedback.ts         bounce / complaint → suppression
infra/
  mail/<Provider>EmailSender.ts      the one adapter wired in composition
  mail/OutboxWorker.ts               leased claim (findOneAndUpdate), back-off, terminal states
presentation/
  routes/mailFeedbackRoutes.ts       provider webhook, signature verified, rate limited
```

The outbox item stores no address and no body. The body is rendered at send time from the stored
submission; if the submission was deleted in the meantime the item ends `cancelled`. This keeps
personal data in one collection and makes deletion from the data panel complete.

One adapter. Tests inject a fake through the composition root; no environment variable chooses
between senders.

### 5.3 Secrets and configuration

- Credentials in a file under a git-ignored `secrets/` folder on the server (verified with
  `git check-ignore`), mounted read-only into the API container. The environment carries only the
  path (`MAIL_CREDENTIALS_FILE`) and the non-secret sender identity (`MAIL_FROM`, `MAIL_FROM_NAME`).
- `config.ts` reads the file once at boot, holds the value in a class whose `toJSON` and
  `inspect` return `"[redacted]"`, and never places it on `process.env`.
- `.env.example` documents the variables with placeholders; the repository and its docs never
  name the real sender domain (public-repo guard). The address chosen by the owner
  (the platform noreply address) is deployment configuration.
- No credentials file: the installation has no mail capability. The form settings API says so,
  enabling notifications is refused (`MAIL_NOT_CONFIGURED`), capture works. This is availability
  of a capability, not a choice between two implementations.

### 5.4 Owner notification (E1)

- Recipient: the e-mail of the project owner's account, only when `emailVerified`. No free
  recipient field in v1: an arbitrary notification address is a relay target and would need its
  own confirmation link.
- `From`: the platform sender. `Reply-To`: the visitor's address only when the form has exactly
  one field of type `email` and its value passed server validation.
- Subject: fixed template with the project name truncated to 60 characters, control characters
  removed. No visitor value in any header.
- Body: plain text plus minimal HTML, every value escaped, labels from the deployed manifest,
  link to the data panel. The message is forwarded in full, as decided; the legal page lists the
  mail provider as a sub-processor (§6).
- Limits: per project 200 per day, then one digest notice "more submissions are waiting in the
  data panel" and nothing more until the next day. The limit is stored and shown, never silent.

### 5.5 Visitor confirmation (E2) — the relay risk

Anyone can type any address into a form. Without controls the platform would send mail, from its
own domain, to people who never asked for it. Additional exposure today: in path mode every site
shares one origin, so the `Origin` check does not stop one site's script from submitting another
site's form (KNOWN_ISSUES, "One origin for every site in path mode").

Safe form:

1. **Fixed template, no submitted content and no owner free text.** "We received the request you
   sent through the form at {site address}." The only variables are the site's platform address
   and the date. Not the project name (owner-controlled, usable for phishing), not the message.
2. **Only on sites with their own origin** (subdomain or custom domain). On the shared-path beta
   origin the confirmation is refused and the settings dialog says why.
3. **Recipient limits by HMAC of the address:** 1 per site per 24 h, 3 across the platform per
   24 h; per site 50 per day; the existing per-IP limits stay in front.
4. **Suppression list** keyed by HMAC (as already decided in `PROJECT_DATA_STORE.md:276-280`):
   hard bounces, complaints, and a one-click "no more mail from this platform" link plus
   `List-Unsubscribe` header in every visitor message.
5. **Opt-in by the owner per form**, default off, available only for form kinds where a
   confirmation is expected (`contact`, `quote_request`, `booking_request`).
6. **`newsletter_request` never gets a plain confirmation.** It gets double opt-in (E3): a
   single-use link stored as a hash, the submission marked pending until confirmed, as
   `PLATFORM_CAPABILITY_RUNTIME.md:339` already requires.
7. The success message of the form never says "we sent you an e-mail"; at most "if the address is
   correct you will receive a confirmation".

### 5.6 Failure handling (refuse versus queue)

| Situation | Behaviour |
|---|---|
| Provider error or timeout | item stays queued; 5 attempts over about 24 h with back-off |
| Attempts exhausted | `failed` with `lastErrorCode`; shown on the submission row in the data panel; one system notification to the owner per day |
| Recipient suppressed | `suppressed`, not sent, shown as such |
| Limit reached | `limited`, not sent, shown as such |
| Owner address hard-bounces | suppression entry + in-app notification "your notification address is bouncing" |
| Mail not configured on the installation | nothing is enqueued; the setting cannot be on |

Nothing is retried forever and nothing is dropped without a stored reason.

### 5.7 Deliverability prerequisites (operator checklist, not code)

- SPF for the sending domain including the provider; a custom return-path subdomain so that SPF
  aligns.
- DKIM, 2048-bit, provider selector published.
- DMARC starting at `p=none` with aggregate reports, moved to `quarantine` and then `reject`
  after two clean weeks.
- The `noreply` address either exists and auto-replies "unmonitored" or the return path absorbs
  bounces; provider feedback webhook configured and its signing secret stored like the credentials.
- A sending subdomain separate from the owner's personal mail is recommended, so that a
  reputation problem on platform mail does not affect ordinary correspondence.

### 5.8 Data protection

- Roles: project owner = controller; platform operator = processor; mail provider =
  sub-processor (named on the legal page, region stated).
- Outbox retention: items removed 30 days after a terminal state. Suppression entries are HMACs
  with no link to a project and are kept for abuse prevention.
- Logs carry item id, kind, status and code. No address, no value.
- The same port serves, later, account verification (AGENTS.md "email verification architecture
  is mandatory") and member sign-in in D5. Choosing the provider now settles the open item in
  `PROJECT_DATA_STORE.md:289`.

---

## 6. Legal pages design

### 6.1 Delivery

Three platform-owned static files written next to the site at publish and into the ZIP:
`legal/privacy.html`, `legal/cookies.html`, `legal/terms.html`. The model is told to link them
with plain relative links and never to write legal text or `href="#"`.

Why files and not `#/privacy` rendered by the runtime, as the analysis proposes:

- legal information must be readable with scripts off;
- "very extensive" text would add tens of kilobytes to every `index.html`, or need a fetch anyway;
- it frees L1 from P4a, so dead privacy/terms links (19 of the 67 classified in Appendix C) are
  fixed right after P1.

Decision 3 (one document with hash routing) concerns the pages the model generates; these are
platform files, like the runtime bundle. In the workspace preview a click on a `legal/` link is
intercepted and the page is shown from `GET /v1/projects/:projectId/legal/:page` (double
sandbox), rendered by the same function.

### 6.2 Content sources

Rendered by one pure function `renderLegalPages(facts, templateVersion, language)`:

| Source | Provides |
|---|---|
| Versioned platform templates (repository, `it` and `en`) | all prose, section structure |
| Controller identity (owner settings: name, contact e-mail, optional postal address and VAT id) | who is responsible |
| Operator identity (`PlatformConfig`, superadmin) | who hosts and processes; abuse contact |
| Service manifest of the published version | categories of data collected per form (`dataCategory`), purposes (`purposeKey` mapped to fixed sentences) |
| Resolved runtime plan | capabilities in use: stored submissions and their retention, e-mail notification and its sub-processor, leaderboards, saves |
| Scan of the published document | third-party hosts contacted (font and script CDNs, embedded maps or video) |
| Governance injections applied at publish | analytics tools and the cookies they set |

No sentence comes from the model. Manifest strings appear only inside the "data collected" table,
escaped.

### 6.3 Responsibility statement

A fixed block at the top of each page, in substance:

> This site was created and published by **{controller}** using the {platform} platform.
> {controller} decides its content and the purposes for which personal data are collected through
> it, and is the data controller and the party responsible for the site. {operator} provides the
> technical service (hosting, form storage, delivery of notifications) on {controller}'s behalf
> and acts as data processor; it does not write, review or endorse the content.
> To report unlawful content: {operator abuse contact}.

Two limits that the owner should know before relying on it:

1. A statement on a page does not by itself allocate responsibility. The processor role requires
   a data processing agreement with each account holder (GDPR art. 28). It belongs in the
   platform's terms of service, accepted at registration or at first publish, with the acceptance
   recorded (the pattern already exists: `Project.dataExportResponsibility`).
2. A hosting provider keeps its exemption only if it acts on notices (DSA art. 6). Hence the
   abuse contact, and a superadmin action that already exists (`isAdminBlocked`).

Both need a lawyer's review of the Italian text before L1 is released. The platform must also keep
its existing line: it "must never claim automatic GDPR compliance"
(`PLATFORM_CAPABILITY_RUNTIME.md:329`). The pages say what the site does; they do not certify it.

### 6.4 Versioning and evidence

- Templates carry an id and a version (`legal-it@<release>`); old versions stay in the repository
  so any past page can be rendered again.
- The deployment record stores `{ templateVersion, language, factsHash, renderedAt }` and the
  facts themselves (small JSON), under AL-P point (a).
- A submission's `privacyNoticeVersion` becomes `platform:<templateVersion>:<factsHash8>`: it
  identifies exactly what the visitor could read.
- A newer template than the one deployed gives the badge "legal text updated — republish" (§7).
  Republish is never automatic.

### 6.5 Language

Templates in Italian and English. The language follows `<html lang>` of the published document,
the same rule the form runtime uses. For any other language the English text is used and the page
says, at the top, that the legal text is available in English only. The Italian version is the
reference text.

### 6.6 Terms page

Use of the site, ownership of the content (the controller's), links to third parties, limitation
of liability within what consumer law allows, a statement that parts of the content were produced
with AI assistance under the controller's responsibility, governing law as set by the controller.
For Arcade games: leaderboard initials and saves, in one short section.

---

## 7. Metadata and badges

### 7.1 Three facts, three places

| Fact | Changes when | Lives in | Computed by |
|---|---|---|---|
| What the artifact contains and asks for | never (per version) | `preview_snapshots.metadata.artifactProfile` | `describeArtifact()` in `CommitArtifactVersion` |
| What runtime a live site carries | at publish and republish | `site_deployments.runtime` + publish-history event | the publish pipeline, from the resolved plan |
| Whether forms are operational, whether an update exists | whenever settings or the platform change | nowhere; computed on read | the project list use case |

Storing the second or third in the snapshot would make an immutable record depend on mutable
state (finding C-8).

### 7.2 `artifactProfile` (schema in `packages/contracts/src/preview.ts`, AL-046)

```ts
artifactProfile?: {
  version: "artifact-profile-v1";
  scannerVersion: number;
  /** Major of the LLM contract the content follows, from the markers and globals found. */
  sdk: { major: number; globals: Array<"Andy" | "AndyArcade"> } | null;   // null = no SDK use
  capabilities: Array<
    "forms" | "site-pages" | "ui" | "data-lists" | "arcade" | "saves" | "leaderboard" | "sound"
  >;
  forms: { managed: number; unmanaged: number };
  pages: number;                      // data-andy-page count, 0 for a single page
  arcade?: { touch: string | null; usesLoop: boolean };
  diagnostics: Array<{ code: string; count: number }>;   // closed list of codes, max 20 entries
};
```

Diagnostic codes at the start: `ANDY_MARKER_UNKNOWN`, `FORM_UNMANAGED`, `FORM_SLOT_MISSING`,
`FORM_SLOT_DUPLICATED`, `LINK_DEAD`, `TOUCH_CONTROLS_CUSTOM`, `LOCAL_STORAGE_USED`,
`SOUND_UNKNOWN`, `DATA_INSTANCE_UNKNOWN`, `MIXED_<BEHAVIOUR>`.

Rules: server-computed, a client value is discarded; not part of `contentHash`; never recomputed
for an existing version, including when the scanner improves (`scannerVersion` tells which rules
applied).

AL assessment: no proposal needed. It adds a field to the one declared shape, through the one
write path, exactly as `contentHash` and `promptExecutionId` were added. It creates no save path,
no precedence and no new way of persisting or activating. Record it in §9 of the AL spec as a
note with its test.

### 7.3 `site_deployments.runtime`

```ts
runtime?: {
  planVersion: "runtime-plan-v2";
  sdkVersion: string;                 // "1.4"
  bundle: { fileName: string; sha256: string } | null;
  modules: Array<{ id: string; version: string; sha256: string }>;
  capabilities: Array<{ id: string; mode?: string }>;
  legal?: { templateVersion: string; language: string; factsHash: string };
  release: string;                    // RELEASE_VERSION that produced the files
};
```

### 7.4 Old artifacts and deployments

No migration and no backfill job. A version without a profile is "legacy — not analysed"; a
deployment without `runtime` is "published before runtime tracking". Both become known the next
time the owner creates a version or republishes. The corpus script can report on old versions
without writing to them.

### 7.5 API

The project list response gains, per project, a compact `status` object built with three batched
queries (active snapshots by project ids with a projection on `metadata.artifactProfile`, live
deployments, the projects' `serviceConfig`):

```ts
status: {
  artifact: { sdk: string | "none" | "legacy"; capabilities: string[]; diagnostics: number };
  forms: "none" | "active" | "not_configured" | "unmanaged_legacy";
  site: null | { runtime: "current" | "update_available" | "untracked"; legal: "current" | "update_available" | "none" };
}
```

`update_available` compares the deployment's `sdkVersion` minor and legal template version with
the current registry. Double sandbox is unchanged: the list is already scoped to `jwt.sub`.

### 7.6 Badges

Standard shelf (`apps/web/components/ProjectCard.tsx`, `Badge` from `@/components/ui`, semantic
tokens, i18n keys):

| Badge | Variant | Shown when |
|---|---|---|
| `SDK 1.x` | secondary | profile present and `sdk` not null |
| `Legacy` | outline | no profile |
| `Forms active` | success | `forms = active` |
| `Forms not configured` | destructive | `forms = not_configured` (click opens the settings dialog) |
| `Form not delivering` | destructive | `forms = unmanaged_legacy` |
| `Pages n`, `Data`, `Sound` | outline | from `capabilities`, at most three chips then `+n` |
| `Update available` | accent | `site.runtime` or `site.legal` is `update_available` (click opens republish) |
| `n issues` | outline | `diagnostics > 0` (click opens the diagnostics list in the workspace) |

Arcade shelf (`apps/web/app/arcade/page.tsx`, cartridge tile next to the NEW badge and the best
score):

| Chip | Shown when |
|---|---|
| `SDK v<n>` | game uses the SDK |
| `Classic` | no profile, or profile with `TOUCH_CONTROLS_CUSTOM` and no `configure` (the game has its own controls; on a phone the platform draws none) |
| save icon | `saves` in capabilities |
| trophy icon | `leaderboard` in capabilities (today inferred from the summary endpoint) |
| speaker icon | `sound` in capabilities |

"Update available" is not shown on the Arcade shelf: the shell always injects the current runtime.

---

## 8. Top risks

| Risk | Why it matters | Mitigation in the plan |
|---|---|---|
| Visitor confirmation used as a spam or phishing relay | sender reputation of the owner's domain; legal exposure | E2 is its own slice, after E1, with fixed text, per-address limits, suppression, per-site origin only |
| Half-migrated versions after editing an old site | double behaviour, invisible content | tolerance tests per replaced behaviour, `MIXED_*` diagnostics, repair rule R-1 kept |
| Paid generation refused at commit for a slot mismatch | money spent, no version | C-13: diagnostics at commit, refusal at publish |
| SDK runtime regression affects every preview and every game in the shell at once | wide blast radius | Arcade compatibility suite as a release gate; published copies are frozen |
| Legal text gives a false sense of cover | the statement alone does not shift liability | DPA in platform terms, recorded acceptance, lawyer review as a release gate of L1 |
| Operator analytics injection without consent tooling | cookie page would describe a non-compliant setup | C-19: page built from facts; consent component planned separately; operator guide warns |
| Stored per-project prompt templates keep old catalogue text | two instructions for one behaviour | C-12: verify, then move the catalogue to a platform-owned segment |
| Publish refusal for unconfigured forms surprises owners | friction at the most visible step | the refusal names the missing input and opens the dialog; after L1 it is two fields, prefilled from the account |

---

## 9. Questions only the owner can answer

- **Q-1. Identity on the public pages.** Legal pages and active forms need the controller's name
  and a contact address in public. Recommended: publish is refused until the owner has confirmed
  them once (prefilled from the account, editable per project). Alternative: publish with the
  account's name and e-mail automatically. The second exposes the login e-mail on every site
  without a deliberate act. Same question for the operator identity on a fresh installation:
  refuse publish, or publish with "operator not configured" stated on the page?
- **Q-2. Republishing an old site whose form is fake.** Recommended: allowed, with a warning and a
  "form not delivering" badge, because the site already works that way (decision 7). Alternative:
  refuse until the form is converted (strict reading of decision 1).
- **Q-3. "Best score" outside the Arcade** (Q5 of the analysis had no explicit recommendation).
  Recommended: best of this device, kept by the platform SDK, always returned with
  `source: "device"`; rejected with `BEST_UNAVAILABLE` where storage does not exist (sandboxed
  preview). Alternative: no best outside the Arcade.
- **Q-4. Mail provider and sending domain.** A transactional provider with bounce and complaint
  feedback (cost decision, already pending before D5), and whether platform mail leaves from a
  dedicated subdomain rather than the main domain.
- **Q-5. Lawyer review and platform terms.** L1 needs a reviewed Italian text and a DPA clause in
  the platform's own terms, accepted by each account. Who provides the review, and may L1 ship to
  the beta server before it?
