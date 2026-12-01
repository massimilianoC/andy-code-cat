# Dati di piattaforma, SDK e siti multipagina — analisi

> **Archived on 2026-12-01 — historical, not current.** Preparatory analysis (written in Italian); its conclusions are implemented and specified in English. Read instead: [specs/PROJECT_DATA_STORE.md](../../specs/PROJECT_DATA_STORE.md), [specs/ANDY_RUNTIME.md](../../specs/ANDY_RUNTIME.md).

> **Data:** 2026-11-27
> **Base analizzata:** `develop@662214e` più il lavoro non ancora committato sul branch
> `feat/arcade-mobile-sdk` (Arcade SDK v2, `packages/contracts/src/arcade.ts`, riepilogo
> leaderboard). I file di quel branch cambiano in queste ore: per `apps/web/app/arcade/page.tsx` si
> citano funzioni e non righe.
> **Metodo:** sola lettura del codice e dei file di compose e configurazione del repository. Nessun
> server avviato, nessuna connessione a database, nessun file `.env` letto. Ciò che non è stato
> possibile verificare è indicato come **non verificato**.
> **Documenti di riferimento:** [PLATFORM_CAPABILITY_RUNTIME.md](../../architecture/PLATFORM_CAPABILITY_RUNTIME.md),
> [ARCADE_MODE_MVP.md](../../specs/ARCADE_MODE_MVP.md), [ARCADE_SDK.md](../../specs/ARCADE_SDK.md),
> [FORMS_CAPTURE.md](../../specs/FORMS_CAPTURE.md), [PROJECT_DATA_PANEL.md](../../specs/PROJECT_DATA_PANEL.md),
> [KNOWN_ISSUES.md](../../project/KNOWN_ISSUES.md), [ARTIFACT_LIFECYCLE_SPEC.md](../../specs/ARTIFACT_LIFECYCLE_SPEC.md).
> **Stato al 2026-11-30:** documento datato, conservato come analisi. Le debolezze S1–S4, la
> sostituzione silenziosa del progetto (§2.2) e S9 sono corrette dalle release 2026.11.28.x; S11 e
> lo script di §4.2 dal branch `feat/project-data-foundation`. Lo stato di ogni punto è nella
> tabella "Stato al 2026-11-30" (§2.3); i punti ancora aperti sono tenuti in
> [KNOWN_ISSUES.md](../../project/KNOWN_ISSUES.md). Il seguito di §1 e §3 è la proposta
> [PROJECT_DATA_STORE.md](../../specs/PROJECT_DATA_STORE.md).

## Sintesi

1. **Lato server esiste già un'astrazione comune, lato browser no.** `ProjectDataCapability` copre
   la consultazione, l'export, la cancellazione e la pulizia alla rimozione del progetto, per ogni
   capability. Scrittura e runtime nel browser, invece, seguono due modelli diversi: il runtime
   form (`window.PageForgeRuntime`, file `pf-*.v1.js` separati, guidato dal manifest) e l'Arcade
   SDK (`window.AndyArcade`, inserito inline, attivato da una ricerca di sottostringa). Conviene un
   solo runtime `window.Andy` con capability tipizzate e un unico contratto server
   `PlatformCapability` con scope obbligatorio. Il lavoro stimato è medio (§1.4).
2. **L'isolamento dei dati regge, ma c'è un difetto grave fuori dalle query.** Un valore non valido
   in `x-project-id` fa sollevare un'eccezione in un middleware asincrono che nessuno intercetta.
   Con Express 4 e Node 22 il processo API termina: qualunque utente autenticato può far cadere
   l'API e azzerare i rate limit in memoria. Seguono per gravità la cancellazione di un utente che
   lascia orfani progetti, dati personali dei form e siti pubblicati, l'assenza di quote e di
   retention su `form_submissions`, e i media pubblici raggiungibili per id anche quando sono
   documenti privati (§2.3).
3. **Collezioni condivise: confermate.** Per questo prodotto collezioni o database per progetto
   costano più di quanto isolano. Il rafforzamento va fatto a livello di repository, di utenze
   MongoDB, di validatori e di registro centrale degli indici (§3).
4. **Database.** Il progetto usa un solo database, `andy-code-cat`, su istanze diverse a seconda
   dell'ambiente. I compose pubblicano Mongo sulla porta host 27018, quindi non collidono con un
   altro MongoDB locale sulla porta di default 27017. Lo script `migrate:db`, però, punta per
   default proprio a `localhost:27017` e può cancellare database (§4).
5. **Siti multipagina.** Il primo passo utile non tocca il modello degli artifact: un preset
   "sito a sezioni" in un solo file, con un menu gestito dalla piattaforma. Il modello
   multi-file (`pages[]`) è una modifica architetturale da proporre secondo AL-031, e la
   generazione pagina per pagina ha senso solo dopo (§5).

---

## 1. Interfaccia SDK per leaderboard e form

### 1.1 Come gli artifact raggiungono oggi i dati di piattaforma

| Canale | Lato browser | Trasporto | Endpoint server | Scope e persistenza |
|---|---|---|---|---|
| Leaderboard (Arcade) | `window.AndyArcade.submitScore(n)`, `packages/contracts/src/arcade.ts:386-390` | `postMessage(…, "*")` al genitore (`arcade.ts:163-167`); la shell accetta solo da `event.source === frame.contentWindow` e solo messaggi validati da `parseArcadeGameMessage` (`arcade.ts:71-107`) | La shell chiama `POST /v1/projects/:projectId/leaderboard` con il JWT del proprietario (`leaderboardRoutes.ts:58-67`) | `{ ownerUserId, projectId, boardId }`, `leaderboard_scores` (`MongoLeaderboardRepository.ts:12,21-23`) |
| Form `capture` | `window.PageForgeRuntime` + `pf-forms-capture.v1.js` (`PlatformRuntimeRegistry.ts:19-24,58`) | `fetch` same-origin a `/p/{publishId}/_pf/forms/{formId}/submit` | `publishedFormSubmitRoutes.ts:156-198` → `SubmitPublishedForm.ts:61-109` | `{ ownerUserId, projectId, formId }` ricavato dal deployment live (`SubmitPublishedForm.ts:68-99`), `form_submissions` |
| Form `mailto` | stessi moduli, adattatore `pf-forms-mailto` | nessuno (hand-off al client di posta) | — | nessuna persistenza |
| Dataset pubblicati | file statici `data/manifest.json`, `data/runtime-*.json` | GET statico | `publishRoutes.ts:540` | sola lettura, scritti al publish (`PublishedDatasetBindings.ts:61,92`) |
| Pannello dati (proprietario) | `apps/web/lib/api/projectData.ts` | REST con JWT + `x-project-id` | `projectDataRoutes.ts:48-96` | `ProjectDataCapability` (`domain/projectData/ProjectDataCapability.ts:35-46`), registro unico in `composition/composeProjectData.ts:18-31` |

Il runtime viene inserito in modi diversi a seconda della capability:

| Superficie | Runtime form | Arcade SDK |
|---|---|---|
| Selezione | dichiarativa: `serviceManifest` del snapshot + `Project.serviceConfig` → `prepareArtifactServices()` (`prepareArtifactServices.ts:10-27`) | euristica: `usesArcadeSdk()` cerca la stringa `AndyArcade` nel codice generato (`arcade.ts:435-437`) |
| Packaging | file separati `pf-*.v1.js` con hash, come prescrive PLATFORM_CAPABILITY_RUNTIME.md "Runtime packaging" | `<script>` inline in testa a `index.html` (`arcade.ts:440-446`) |
| Anteprima | `CommitArtifactVersion.ts:42` (server) | `buildPreviewDoc.ts:27-30` (client) |
| Publish | `PublishProject.ts:322` | `PublishProject.ts:350` e `:450`, due flussi di publish |
| ZIP | `ExportLayer1Zip.ts:393,437` | mai (ARCADE_SDK.md §1) |
| Global | `window.PageForgeRuntime` | `window.AndyArcade` |

### 1.2 Esiste un'astrazione comune?

**Lato proprietario sì.** `ProjectDataCapability` (`groups`, `list`, `exportRecords`,
`deleteRecord`, `clear`, sempre con lo scope intero) è implementata da `LeaderboardProjectData` e
`FormsProjectDataCapability` e registrata una sola volta (`composeProjectData.ts:18-27`). Lo stesso
registro alimenta la cancellazione del progetto (`DeleteProject.ts:192`, via
`composeProjectDataRegistry()` in `projectRoutes.ts` e `recoveryRoutes.ts`). È l'elemento più solido
e più riusabile del sistema.

**Sulla scrittura e nel browser no.** Ciascuno dei due flussi ha:

- una propria superficie globale (`PageForgeRuntime` / `AndyArcade`) e un proprio protocollo
  (`fetch` same-origin / `postMessage` con `source`);
- una propria regola di attivazione (manifest + impostazioni / sottostringa nel codice);
- un proprio modello di fiducia in scrittura (endpoint pubblico anonimo risolto dal deployment /
  JWT del proprietario tramite la shell);
- una propria regola di parità tra anteprima, publish e ZIP. Per l'Arcade la parità è assente nello
  ZIP e l'anteprima la calcola il client: questo diverge dal principio "preview, publish e ZIP
  risolvono lo stesso manifest/runtime plan" (PLATFORM_CAPABILITY_RUNTIME.md, gate finali).

L'attivazione per sottostringa è fragile in entrambe le direzioni: un commento o una stringa che
contiene `AndyArcade` attiva il runtime; un riferimento costruito dinamicamente non lo attiva. Va
anche detto che `injectArcadeRuntime` inline nel documento è il contrario della regola "Platform
logic must be shipped in separate files", che oggi vale per i form.

### 1.3 Quanto è riusabile per nuove capability

| Capability candidata | Riuso possibile oggi | Cosa manca |
|---|---|---|
| Salvataggi di gioco (slot per giocatore) | pannello dati e purge: subito | identità del giocatore sul sito pubblico, quota per progetto, endpoint pubblico con nonce |
| Sondaggi / voti | validazione da manifest (come i form), pannello dati | aggregazione pubblica in lettura (risultati), anti-voto multiplo |
| Commenti | pannello dati, export | moderazione, lettura pubblica, anti-spam, notifiche |
| Key-value store | nessuno dei due flussi così com'è | schema per chiave dichiarato nel manifest, limiti di dimensione, policy lettura/scrittura pubblica |
| Dati di navigazione (menu) | manifest dichiarativo | è un dato di **build**, non di runtime: va nel snapshot, non in una collection (§5) |

Aggiungere un metodo ad `AndyArcade` (ARCADE_SDK.md §6) funziona solo dentro la shell, dove scrive
il proprietario. Su un sito pubblicato non esiste un genitore, e il canale Arcade non ha un
percorso di scrittura pubblico. Senza un modello comune, ogni nuova capability pubblica
replicherebbe a mano i nove controlli di `publishedFormSubmitRoutes.ts` e `SubmitPublishedForm.ts`.

### 1.4 Proposta: un solo "platform SDK"

**Browser: un solo runtime iniettato.**

```text
window.Andy = {
  version, capabilities: ["scores", "forms", "kv"],        // solo quelle del runtimePlan
  scores: { submit(boardId?, score, player?) },
  forms:  { /* il runtime form attuale, invariato */ },
  kv:     { get(key), set(key, value) },                     // futuro
  site:   { navigate(pageId), pages() },                     // §5
  arcade: { configure, fit, on, off, vibrate, menu, exit },  // l'attuale AndyArcade
  on(event, fn)
}
```

- È un unico modulo `pf-runtime-core` più un modulo per capability, scelti dal `runtimePlan`
  (`packages/contracts/src/runtimePlan.ts`) e quindi dal manifest, non da una sottostringa.
  `AndyArcade` resta come alias per compatibilità con i giochi già generati.
- **Tre trasporti, scelti dalla piattaforma e mai dal modello:** `shell` (postMessage verso la
  shell Arcade o il workspace, che scrive col JWT del proprietario), `site` (`fetch` same-origin
  verso `/p/{publishId}/_pf/{capability}/{instanceId}/{action}`), `none` (ZIP e anteprima senza
  backend: le chiamate restituiscono `{ ok: false, reason: "unavailable" }`, senza perdite
  silenziose, come fa oggi `submitUrls: null` per i form).
- Ogni chiamata è sicura anche quando il runtime manca: il modello scrive
  `window.Andy?.scores?.submit(n)`.

**Server: un solo contratto di capability.**

```ts
interface PlatformCapability<Cmd, Rec> {
  id: "scores" | "forms" | "kv" | …;             // anche id del pannello dati
  version: `v${number}`;
  manifestSchema: ZodType;                         // istanza dichiarata nel serviceManifest
  scope: "owner+project+instance";                 // obbligatorio, non configurabile
  publicWrite?: { schema: ZodType<Cmd>; limits: { perIp, perSite, maxBodyBytes };
                  quota: { maxRecordsPerInstance, maxBytesPerProject };
                  policy: (ctx: ResolvedDeployment) => Refusal | null };
  ownerWrite?: { schema: ZodType<Cmd> };
  retention: { defaultDays: number; maxDays: number };   // → expiresAt + indice TTL
  indexes: IndexSpec[];                                   // → registro centrale (§3.3)
  data: ProjectDataCapability;                            // pannello, export, purge
}
```

Un solo router pubblico `/p/:publishId/_pf/:capability/:instanceId/:action` esegue, nell'ordine,
rate limit → content type → host del sito → Origin → body → risoluzione del deployment live →
`policy` → validazione → quota → scrittura. Sono esattamente i passaggi che oggi esistono solo per
i form (`publishedFormSubmitRoutes.ts:156-163`, `SubmitPublishedForm.ts:65-96`), estratti una
volta.

**Cosa serve, in ordine:**

1. Estrarre la pipeline pubblica dei form in un `PublicCapabilityGateway` e migrare i form su di
   essa, rimuovendo il percorso vecchio nella stessa modifica (Rule Zero).
2. Spostare l'Arcade SDK nel `PlatformRuntimeRegistry` come modulo `pf-arcade.v2.js`, attivato da
   una voce del manifest (`capabilities: ["arcade"]`) invece che da `usesArcadeSdk`, e incluso
   anche nello ZIP con trasporto `none`.
3. Portare la leaderboard pubblica (ARCADE_MODE_MVP.md §6.1) come prima capability nuova sul
   gateway: è la prova che il contratto regge un secondo caso.
4. Solo dopo, `kv` e i salvataggi, con quota e TTL obbligatori.

Stima: i punti 1-2 valgono circa una settimana-uomo con i test di parità; il punto 3 è una
modifica `critical` (nuova rotta pubblica in scrittura) da sottoporre a revisione dedicata.

---

## 2. Sicurezza, privacy, sandboxing

### 2.1 Cosa funziona già

| Controllo | Evidenza |
|---|---|
| Ogni accesso ai dati passa dal backend; il codice generato non riceve mai credenziali | `arcade.ts:23` (nessun token nel frame), `FORMS_CAPTURE.md` "capture config contains nothing secret" |
| Scope completo in ogni query di leaderboard e form | `MongoLeaderboardRepository.ts:21-27,90,98,138,144`; `MongoFormSubmissionRepository.ts:28-32,128,134` |
| Doppio sandbox + controllo path = header per leaderboard e pannello dati | `leaderboardRoutes.ts:25-31,48,58,69`; `projectDataRoutes.ts:34-46` |
| Lo scope di scrittura pubblica è derivato solo dal deployment live | `SubmitPublishedForm.ts:68-99` |
| Ricerca testuale senza iniezione regex/NoSQL | `MongoLeaderboardRepository.ts:30-32`; `MongoFormSubmissionRepository.ts:34-60`; `search` ≤ 100 caratteri |
| Body rigidi (`.strict()`) e validazione da manifest | `leaderboard.ts:19-27`; `FormSubmissionValidator.ts` |
| Iframe di anteprima con origin opaca | `sandbox="allow-scripts"` (`workspace/[projectId]/page.tsx:3191`, `ProjectCard.tsx:158`, `ProjectVersionsPanel.tsx:171`); Arcade `allow-scripts allow-pointer-lock` |
| Controllo `event.source` sui messaggi | workspace `page.tsx:1670`; Arcade, handler `onMessage` in `arcade/page.tsx`; runtime `arcade.ts:410-413` |
| I siti non vengono mai eseguiti sull'origin dell'app | `publicSiteAddress.ts:79-116`; avviso all'avvio se `CORS_ORIGIN="*"` (`config.ts:156-158`) |
| CORS limitato alle origin dell'app | `app.ts:47-63` |
| La cancellazione del progetto ripulisce ogni capability registrata | `DeleteProject.ts:190-199` |
| Export limitato e CSV protetto da formula injection | PROJECT_DATA_PANEL.md §4 |

### 2.2 Un utente può leggere o scrivere i dati di un altro?

Sulle rotte esaminate, **no**:

- `leaderboard_scores`: tutte le rotte richiedono JWT, sandbox e path = header; il riepilogo
  `GET /v1/leaderboards/summary` (nuovo, non ancora committato) filtra per `ownerUserId` del JWT
  (`leaderboardRoutes.ts:38-46`, `MongoLeaderboardRepository.ts:105`).
- `form_submissions`: la scrittura è pubblica ma lo scope viene dal server. Lettura, export e
  cancellazione passano solo dal pannello dati, con scope `{ ownerUserId, projectId }`.
- Pannello dati, export, clear, delete: `projectDataRoutes.ts`, scope da JWT + sandbox.
- Rotte `/p/`: servono solo contenuti pubblici, oppure scrivono con uno scope risolto lato server.

Il difetto strutturale è un altro. Delle 21 famiglie di rotte con `/projects/:projectId`, solo
`leaderboardRoutes`, `projectDataRoutes`, `didacticRoutes` e `adminRoutes` leggono il path del
progetto. Le altre (es. `formServiceRoutes.ts:24-36`, `publishRoutes.ts:118-193`,
`conversationRoutes.ts:103-110`) lo ignorano e agiscono sul progetto dell'header. Non c'è fuga di
dati, perché l'header è comunque verificato, ma è una sostituzione silenziosa vietata dal
corollario "refuse, do not substitute" di AGENTS.md.

### 2.3 Debolezze, in ordine di gravità

| # | Gravità | Debolezza | Evidenza | Correzione |
|---|---|---|---|---|
| S1 | **Alta** | **Crash dell'API con un `x-project-id` non valido.** `sandboxMiddleware` è `async` e non ha `try/catch`. `findByIdForUser` esegue `new ObjectId(projectId)`, che con una stringa non esadecimale solleva `BSONError` (verificato con il driver installato). Express 4 ignora la promise rifiutata, nel codice non c'è un handler `unhandledRejection` e Node 22 termina il processo. Con `restart: unless-stopped` il servizio riparte, ma ogni richiesta lo abbatte di nuovo e azzera i rate limit in memoria. | `sandboxMiddleware.ts:22`; `MongoProjectRepository.ts:65-71`; `apps/api/package.json:35` (express ^4.19); nessun `process.on("unhandledRejection")` in `apps/api/src`; Dockerfile `node:22` | Validare con `ObjectId.isValid` e rispondere `400 INVALID_PROJECT_ID`; `try/catch` → `next(err)` in ogni middleware async (o un wrapper unico); test e2e con header `x`, `../`, 24 caratteri non esadecimali. Analisi statica, **non riprodotto** su un'istanza viva. |
| S2 | **Alta** (privacy) | **La cancellazione di un utente cancella solo la riga `users`.** Progetti, `form_submissions` (dati personali di visitatori), `leaderboard_scores`, asset e siti pubblicati restano. I siti continuano a essere serviti: i form rifiutano, ma le pagine no (FORMS_CAPTURE.md, punto 7: "stricter than page serving"). | `admin/DeleteUser.ts:20` | Eseguire `DeleteProject` per ogni progetto dell'utente (purge compreso), poi gli asset e i deployment, poi l'utente; test che dopo la cancellazione non resti alcun documento con quell'`ownerUserId` in nessuna collection. |
| S3 | **Media** | **`form_submissions` senza quota e senza retention.** 300 invii ogni 10 minuti per sito, fino a 16 KB ciascuno, cioè fino a circa 43.000 record e circa 700 MB al giorno per sito, senza tetto. La leaderboard ha invece un tetto di 500 voci per board. | `MongoFormSubmissionRepository.ts:79-95`; `publishedFormSubmitRoutes.ts:39-43`; FORMS_CAPTURE.md "Retention"; `ManageLeaderboard.ts:6,28` | Quota per form e per progetto (record e byte) con rifiuto `409 FORM_QUOTA_EXCEEDED`; `expiresAt` calcolato dal server + indice TTL (già previsto in PLATFORM_CAPABILITY_RUNTIME.md); notifica al proprietario. |
| S4 | **Media** | **Media pubblici per id per ogni tipo di asset.** `/p/media/:assetId` serve qualunque asset di progetto senza autenticazione, documenti caricati per contesto compresi (PDF, fogli di calcolo). L'id è un UUID, ma può filtrare da HTML pubblicati, log, referrer, export o prompt. | `publicMediaRoutes.ts:23-65`; `MongoProjectAssetRepository.ts:181-185` (`findOne({ _id })` senza altri filtri) | Servire pubblicamente solo i media visivi o quelli referenziati da un deployment live; documenti e dataset solo con JWT; flag `public` sull'asset impostato dal publish. |
| S5 | **Media** | **MongoDB senza autenticazione nei compose del repository.** Le porte sono su loopback, ma ogni processo locale ha accesso completo, e lo stesso vale per ogni altro MongoDB locale senza auth (§4). Dove l'autenticazione c'è, la configurazione tipica (`MONGO_INITDB_ROOT_*` e `authSource=admin` nell'URI dell'app) fa girare l'app come root. | `docker-compose.yml:21-23`; `docker-compose.deploy.yml:16-19` | Utenze dedicate (§3.3): `andy_app` con `readWrite` sul solo DB `andy-code-cat`, root riservato alla manutenzione; aggiungere auth al compose deploy. |
| S6 | **Media** | **Un solo origin condiviso da tutti i siti in modalità path.** Con un unico `sitesOrigin` i siti di utenti diversi sono same-origin tra loro. La CSP consente `frame-src 'self'` e `connect-src 'self'`, quindi il sito A può incorniciare il sito B, leggerne DOM e `localStorage`, e inviare form a nome di B superando il controllo Origin. Oggi l'impatto è basso perché nessun segreto vive sull'origin dei siti; diventa alto il giorno in cui un SDK conserva lì un token (sessione del giocatore, nonce, `kv` privato). | `publishRoutes.ts:314-321`; `publicSiteAddress.ts:92-101`; `publishedFormSubmitRoutes.ts:71-85` | Prima di qualunque credenziale lato client: un sottodominio per sito (modalità `subdomain`), oppure la direttiva CSP `sandbox allow-scripts allow-forms allow-popups` sulle pagine pubblicate. Quest'ultima rende l'origin opaca, ma impone che le rotte `_pf` accettino `Origin: null` con un altro legame (nonce emesso dal server). Aggiungere `frame-ancestors`. |
| S7 | **Media** | **Rate limit in memoria e prima dell'autenticazione.** Si perdono a ogni riavvio (vedi S1), non reggono più istanze e sulle rotte autenticate contano per IP, non per utente: gli utenti dietro un NAT si penalizzano a vicenda e le richieste anonime consumano il budget. Il login non ha limiti nell'API: c'è solo `limit_req` in nginx, e KNOWN_ISSUES segnala che `local.conf` spedito in produzione lo aggira. | `leaderboardRoutes.ts:22-23,38`; `projectDataRoutes.ts:30-32,48`; `publishedFormSubmitRoutes.ts:35-43`; `nginx/nginx.conf:19` | Store condiviso (Mongo, collection TTL `rate_limits`) se si va oltre una sola istanza; `keyGenerator` per `userId` dopo `authMiddleware`; limite di login nell'API. |
| S8 | Bassa | **Il controllo Origin non autentica.** Senza `Origin` e `Referer` la richiesta passa: qualunque client non-browser invia form. È documentato, ma per leaderboard pubbliche e voti serve una prova d'interazione. | `publishedFormSubmitRoutes.ts:76` | Nonce di sessione emesso dal server al caricamento della pagina (già pianificato in ARCADE_MODE_MVP.md §6.1), idempotency key, challenge opzionale. |
| S9 | Bassa | **Guardia contro il path traversal per prefisso.** `resolved.startsWith(path.resolve(dir))` accetta anche una cartella sorella con lo stesso prefisso (`abc123` / `abc1234`) se il parametro decodificato contiene `../`. Si leggono solo file di altri siti, già pubblici. | `LocalFileStorage.ts:144-150`; rotte `publishRoutes.ts:523,540` | Confrontare con `dir + path.sep`. Come il reverse proxy tratti `%2F`: **non verificato**. |
| S10 | Bassa | **Salvataggio WYSIWYG falsificabile dal codice generato.** Con la modalità EDIT attiva, il codice del progetto (o una pagina esterna verso cui il frame naviga) può inviare `pf-edit-save` e far salvare una versione con HTML arbitrario. Il controllo `event.source` passa, perché il `contentWindow` non cambia. L'effetto resta nel progetto del proprietario. | `workspace/[projectId]/page.tsx:1688-1693` | Nonce per caricamento, controllo `event.origin === "null"`, conferma nella shell e non nel frame. |
| S11 | Bassa | **Filtri admin non validati.** `search` finisce in `$regex` senza escape (ReDoS) e `presetId`/`ownerId` arrivano da `req.query` senza tipo: il parser `qs` di Express 4 accetta `?presetId[$ne]=` e `new ObjectId` può sollevare eccezioni. Riguarda solo il superadmin. | `adminRoutes.ts:573-575`; `MongoProjectRepository.ts:132-139` | Schema zod per la query admin; escape della regex come nel pannello dati. |
| S12 | Bassa | **`ipHash` = `sha256(salt + IP)`.** Lo spazio IPv4 è piccolo: chi conosce il sale (il sale derivato da `EXPORT_JWT_SECRET` è noto all'operatore) inverte l'hash per forza bruta. È un dato pseudonimizzato, non anonimo. | `SubmitPublishedForm.ts:19-27` | HMAC con segreto dedicato e ruotato (`FORM_IP_HASH_SALT` obbligatorio in produzione), troncamento, retention breve separata. |
| S13 | Info | La CSP pubblicata ammette `'unsafe-inline'`, `'unsafe-eval'` e qualunque `https:`: l'isolamento è affidato solo alla separazione degli origin (KNOWN_ISSUES, "two CSPs"). Le scritture della leaderboard sono falsificabili dal giocatore (documentato). | `publishRoutes.ts:314-321` | Accettato per l'alpha; da rivedere con S6. |

#### Stato al 2026-11-30

| # | Stato |
|---|---|
| S1 | Corretto (2026.11.28.1): id non validi rifiutati prima del driver, errori a `next()`, gestione di `unhandledRejection`. Anche la differenza tra progetto del path e dell'header (§2.2) ora è rifiutata (`PROJECT_SCOPE_MISMATCH`). |
| S2 | Corretto (2026.11.28.x): cancellazione completa di account e progetti. |
| S3 | Corretto (2026.11.28.x): quota per form e per progetto, `expiresAt` e indice TTL. Resta da fare un codice di rifiuto dedicato e l'avviso al proprietario (KNOWN_ISSUES). |
| S4 | Corretto in parte: `/p/media` serve solo immagini, video e audio. La limitazione ai deployment live richiede URL firmati per le anteprime (KNOWN_ISSUES). |
| S5 | Aperto (KNOWN_ISSUES, "MongoDB authentication"). |
| S6 | Aperto (KNOWN_ISSUES, "One origin for every site"); prerequisito delle fasi D4–D5 di PROJECT_DATA_STORE.md. |
| S7 | In parte: limiti su login, registrazione, refresh e cambio password; contatori ancora in memoria e per IP (KNOWN_ISSUES). |
| S8 | Aperto. |
| S9 | Corretto: il confronto usa `root + path.sep`. |
| S10 | Mitigato: i messaggi sono accettati solo dal frame di anteprima e solo con la modalità EDIT attiva. |
| S11 | Corretto (`feat/project-data-foundation`): filtri validati da `adminProjectListFiltersSchema`, ricerca trattata come testo letterale. |
| S12 | Invariato: `FORM_IP_HASH_SALT` facoltativo, altrimenti derivato da un segreto. |
| S13 | Accettato per l'alpha, da rivedere con S6. |

### 2.4 L'artifact può raggiungere token o API?

- **Nel workspace e nell'Arcade:** no. Il frame ha un origin opaco (`sandbox` senza
  `allow-same-origin`) e i token stanno nel `localStorage` dell'app (`apps/web/lib/token-store.ts:18-23`).
  Il frame può chiamare `/v1`, ma senza token e con un `Origin: null` che il CORS non riconosce.
  Verso la shell può inviare solo i messaggi validati da `parseArcadeGameMessage` o dall'handler
  del workspace, con il limite visto in S10.
- **Sul sito pubblicato:** no, purché l'installazione abbia un `sitesOrigin` separato o la
  modalità subdomain. `decideSiteRequest` rifiuta o reindirizza i contenuti sugli host dell'app
  (`publicSiteAddress.ts:92-115`) e `/v1` non è inoltrato sull'origin dei siti. Con
  `CORS_ORIGIN="*"` (default di sviluppo, `config.ts:83`) gli host dell'app non sono riconoscibili
  e la protezione decade: c'è un avviso all'avvio, ma non un blocco.

---

## 3. Una collection condivisa o una per progetto/istanza

### 3.1 Confronto

| Criterio | Collection condivise + scope (attuale) | Collection per progetto | Database per progetto/istanza |
|---|---|---|---|
| Isolamento | logico: dipende dal fatto che ogni query porti lo scope; si fa rispettare con tipi, test e validatori | logico anch'esso: lo stesso utente MongoDB vede tutte le collection; un nome di collection sbagliato equivale a un filtro sbagliato | più forte solo con un utente MongoDB per database, che il processo API, unico, dovrebbe gestire tutti insieme |
| Indici | uno per collection, definiti una volta | N × indici; ogni nuova capability si moltiplica per i progetti | come a sinistra, moltiplicato per database |
| Limiti MongoDB | nessuno rilevante | WiredTiger usa un file per collection e uno per indice, con costi di cache e di file handle; MongoDB sconsiglia una collection per tenant (citato in PLATFORM_CAPABILITY_RUNTIME.md) | come a sinistra, più il costo di catalogo per database |
| Risorse su un'istanza piccola | adatte | con 1000 progetti × 2 capability × 3 indici sono circa 6000 file: pressione su una cache WiredTiger ridotta | peggio |
| Backup e restore | un `mongodump` del DB; restore di un progetto con `--query` sullo scope | restore per progetto più semplice | restore per progetto semplice; backup più lenti |
| Cancellazione | `deleteMany(scope)` via registro | `drop()`, semplice | `dropDatabase()`, semplice |
| Migrazioni | una per collection | una per progetto, con coordinamento e stati parziali | come a sinistra |
| Analisi trasversali e quote | una aggregazione | N query | N connessioni |
| Coerenza col codice | è quanto prescrivono PLATFORM_CAPABILITY_RUNTIME.md e i due repository | da riscrivere | da riscrivere più il routing delle connessioni |

**Raccomandazione:** mantenere le collection condivise per capability. Il database dedicato resta
il "tier enterprise" già previsto (stesse porte di dominio, collocazione diversa), da attivare per
pochi clienti con esigenze di residenza o di backup proprio. Quello che manca non è
l'isolamento fisico ma la sua **dimostrazione** e la difesa in profondità.

### 3.2 Debolezze del modello attuale

- Lo scope è una convenzione dei singoli repository: `scopeFilter()` e `projectFilter()` sono
  riscritti in ogni file, e nulla impedisce a un nuovo metodo di omettere un campo.
- Collection "storiche" come `preview_snapshots` e `conversations` sono filtrate solo per
  `projectId` (`MongoPreviewSnapshotRepository.ts:95-98`, `MongoConversationRepository.ts:76-78`) e
  si affidano al sandbox a monte. È corretto oggi, ma è un livello di difesa in meno rispetto alle
  capability.
- Gli indici sono creati in modo pigro e sparso: `createIndex` compare in 24 repository, alla prima
  chiamata e con stato in una variabile di modulo (es. `MongoLeaderboardRepository.ts:34-55`), più
  tre `ensureIndexes()` all'avvio (`index.ts:17-19`). `projects`, `users`, `preview_snapshots` e
  `conversations` non dichiarano alcun indice nel codice. In particolare non c'è un indice unico
  sull'email in `users`; se esista nel database è **non verificato**.
- Nessun validatore `$jsonSchema`, nessun registro di migrazioni, TTL solo su 3 collection
  (`MongoExportRepository.ts:96`, `MongoExecutionLogRepository.ts:40`, `MongoUserTemplateRepository.ts:61`).

### 3.3 Rafforzamento concreto

1. **Test di contratto sullo scope** (implementato il 2026-11-30:
   `apps/api/src/infra/repositories/__tests__/capabilityScopeIsolation.test.ts`), uno per repository di capability, eseguiti su
   MongoMemoryServer: due tenant e due progetti con dati speculari; ogni metodo, chiamato con lo
   scope di A, non deve mai restituire, contare, cancellare o modificare documenti di B. Il test
   deve essere generico, cioè iterare i metodi della porta, così che un metodo nuovo senza test
   faccia fallire la suite.
2. **Base `ScopedCollection<TScope>`** in `infra/db`: espone solo `find(scope, filter)`,
   `deleteMany(scope, filter)` e simili, compone lo scope per costruzione e rifiuta filtri con chiavi
   di scope o operatori di primo livello (`$where`, `$expr` fuori da una lista ammessa).
3. **Registro centrale di indici e migrazioni**: `infra/db/schemaRegistry.ts` dichiara per ogni
   collection indici, TTL e validatore; un comando `npm run db:migrate` e un controllo all'avvio
   che fallisce se mancano indici obbligatori. Si tolgono i `createIndex` pigri dai 24 repository
   nella stessa modifica (Rule Zero). Le migrazioni versionate vivono nella collection
   `schema_migrations`.
4. **Validatori `$jsonSchema`** (`validationAction: "error"`) sulle collection di capability:
   `ownerUserId`, `projectId`, l'id d'istanza e `createdAt` obbligatori e tipizzati; `fields` con
   `maxProperties`.
5. **Utenze MongoDB a privilegio minimo:**
   - `andy_app`: `readWrite` su `andy-code-cat`, senza `dbAdmin` (gli indici li crea il comando di
     migrazione);
   - `andy_migrate`: `dbAdmin` + `readWrite`, usato solo da `db:migrate` e dagli script;
   - `andy_backup`: ruolo `backup`;
   - `andy_public_write` (fase successiva): ruolo personalizzato con `insert` su `form_submissions`
     e sulle future collection pubbliche, più `find` su `site_deployments`, `projects` e
     `preview_snapshots`. Ha senso solo se la pipeline pubblica gira in un processo, o almeno in
     un `MongoClient`, separato: con un solo processo e due client il guadagno è limitato agli
     errori di programmazione, non a una compromissione del processo.
6. **TTL e quote** per ogni capability (S3), dichiarati nel contratto `PlatformCapability.retention`.
7. **Test di cancellazione completa**: dopo `DeleteProject` e dopo la cancellazione di un utente
   (S2), nessuna collection deve contenere documenti con quello scope.

---

## 4. Quali sistemi usano questi database

### 4.1 Database di Andy Code Cat

| Ambiente | Istanza | Porta host | DB | Auth | Fonte |
|---|---|---|---|---|---|
| Dev (compose) | `andy-code-cat-mongodb`, `mongo:7`, bind `./data/mongodb` | loopback, 27018 | `andy-code-cat` | no | `docker-compose.yml:17-25,59,89` |
| Deploy (compose) | `andy-code-cat-mongodb`, volume `andy-code-cat_mongodb_data` | loopback, `${MONGO_EXTERNAL_PORT:-27018}` | `andy-code-cat` | no | `docker-compose.deploy.yml:12-22,60,90`; `install.sh:149-155` |
| Istanza di produzione con compose privato | stesso container, solo rete interna | nessuna | `andy-code-cat` | sì, da verificare se con utente dedicato o root | configurazione fuori dal repository |
| Storico | DB `pageforge` (nome precedente) | — | `pageforge` | — | `scripts/migrate-db-rename.ts:37` |

`config.ts:22-23` richiede `MONGODB_URI` e imposta `MONGODB_DB_NAME` a `andy-code-cat` per default;
`.env.example:9-10,34` documenta gli stessi valori. Nei compose del repository nessun altro
servizio, API e worker a parte, si collega a Mongo.

### 4.2 Un altro MongoDB locale sulla porta di default

Sulla stessa macchina di sviluppo può girare un altro MongoDB, di un altro progetto, sulla porta
di default `27017` e senza autenticazione.

- **Porta:** nessuna collisione. Andy Code Cat pubblica Mongo su 27018 e i servizi interni usano
  `mongodb:27017` sulla rete Docker.
- **Nome del DB:** `andy-code-cat` e `pageforge` sono nomi specifici di questo progetto ed è
  improbabile che un altro progetto li usi, ma va controllato caso per caso.
- **Rischio concreto:** `apps/api/src/scripts/migrate-db-rename.ts:39` usa per default
  `mongodb://localhost:27017`. Lanciato sull'host (`npm run migrate:db -w apps/api`) senza
  `MONGODB_URI` nell'ambiente o nel `.env` caricato da `dotenv`, si collega a qualunque MongoDB
  ascolti su 27017. Lì crea `andy-code-cat`, può eseguire `drop()` delle collection di
  destinazione (`:88-100`) e alla fine `dropDatabase()` della sorgente (`:161`). Gli altri script
  usano 27018 (`storage-probe.ts:3`, `migrate-assets-to-storage.ts:4`) o richiedono `MONGODB_URI`.
  Allo stesso modo, un `npm run dev` dell'API sull'host con un URI su `localhost:27017` scriverebbe
  in quell'altra istanza senza errori, se è senza autenticazione (**non verificato**: dipende dai
  `.env` locali).
- **Copie del repository:** una seconda copia del repository avviata in locale con lo stesso
  `name:` di compose e gli stessi `container_name` agisce sugli stessi container. I dati restano
  separati perché il bind `./data/mongodb` è relativo alla cartella.

**Correzioni** (applicate il 2026-11-30: `MONGODB_URI` obbligatorio e nessun `dropDatabase()`
automatico, lo script stampa il comando da eseguire a mano; il controllo dei database estranei non
serve più senza cancellazione automatica): default di `migrate-db-rename.ts` a `localhost:27018`,
oppure `MONGODB_URI` obbligatorio; prima di qualunque `drop` lo script deve elencare i database dell'istanza e
rifiutarsi se ne trova di estranei (`andy-code-cat`, `pageforge`, `admin`, `config`, `local` sono
i soli attesi). Per una copia avviata accanto all'originale, cambiare `name:` e `container_name`.

---

## 5. Oltre la landing: generare siti interi

### 5.1 Stato attuale

- L'artifact è sempre `{ html, css, js }`: `previewArtifactsSchema`, `packages/contracts/src/preview.ts:35-38`.
  Il manifest di servizio sta accanto, nel snapshot (`PreviewSnapshot.ts:25-27`).
- Il publish scrive `index.html`, `style.css`, `script.js`, i moduli `pf-*` e `data/*` in
  `/data/www/{publishId}/` (`PublishProject.ts:353-366`).
- Il server statico serve già `/:publishId/:file` con qualunque `.html` (`publishRoutes.ts:28-44,523-538`),
  ma su un solo livello, senza URL puliti (`/about` restituisce 404), con cache di un giorno per i
  file diversi da `index.html` (`:494-496`, quindi pagine vecchie dopo un ripubblico) e senza
  MIME per `.xml`/`.txt` (niente `sitemap.xml` né `robots.txt` servibili correttamente).
- L'anteprima è un unico `srcdoc` (`buildPreviewDoc.ts:27`): i link relativi tra pagine non
  funzionano dentro un `srcdoc`.
- `pageModel` prevede già `multi_page` (`ProjectPreset.ts:10`), ma nessun preset lo usa.
- `slide_deck` (preset `slideshow`, `ProjectPreset.ts:630-670`) è un solo HTML con N `div.slide`
  da 1270×714, paginazione JS e CSS di stampa (`cssConstraints`). È la prova che "più schermate in
  un file" funziona già con la pipeline attuale.
- I18N_ARTIFACTS_SPEC.md:517 cita un `pages[]` nel worker di Layer 2, non specificato.

### 5.2 Confronto delle opzioni

| Dimensione | (a) Un file, sezioni e routing client | (b) Multi-file `pages[]` + navigation SDK | (c) Evoluzione incrementale dalla landing |
|---|---|---|---|
| Modello snapshot/artifact | invariato; al più un `siteManifest` (nav) accanto a `serviceManifest` | `artifacts.pages: [{ id, path, title, html }]` + CSS/JS condivisi; modifica AL-031 da proporre e argomentare (AL-032) | come (b), più la provenienza per pagina (generazione o modifica di una singola pagina) |
| Anteprima | invariata (hash routing in `srcdoc`) | selettore di pagina; un `srcdoc` per pagina; i link interni vanno riscritti in `Andy.site.navigate` | come (b) |
| Publish | invariato | N file HTML, URL puliti (`/{page}/` o fallback `.html`), cache come `index.html`, `sitemap.xml`, `robots.txt` | come (b) |
| SEO | debole: una sola URL, un solo `<title>`; il contenuto è comunque nell'HTML | piena: meta, canonical e OG per pagina | piena |
| Budget di token | cresce linearmente col numero di sezioni in una sola risposta; oltre 5-6 pagine ricche c'è rischio di troncamento (stima) | se generato in un colpo, peggio di (a) | limitato: una pagina per chiamata, più una chiamata breve per la nav; costo totale più alto, rischio per chiamata più basso |
| Editing nel workspace | invariato (WYSIWYG, ispettore, focus) | da estendere: focus e WYSIWYG per pagina, diff per pagina | come (b), più "rigenera questa pagina" |
| Navigation SDK | utile: menu gestito dalla piattaforma, deep link `#/about` | serve soprattutto per l'anteprima: sul sito pubblicato bastano link normali | come (b) |
| Rischio | basso | medio-alto: tocca contratti, lifecycle, anteprima, publish, ZIP ed export | alto: si aggiunge alla (b) l'orchestrazione multi-chiamata e la coerenza tra le pagine |

### 5.3 Valutazione

Fare (b) e (c) insieme, adesso, complica troppo la piattaforma. Tocca il contratto più centrale
(l'artifact) e quindi tutte le superfici: anteprima, versioni, WYSIWYG, publish, ZIP, export,
hash dei contenuti, prompt trace. Per molti piccoli siti reali (5 pagine: home, servizi, chi siamo,
contatti, privacy), (a) con un buon menu dà l'80% del valore senza cambiare modello. Il limite vero
di (a) è la SEO per pagina; diventa il motivo per passare a (b) quando un cliente lo chiede.

### 5.4 Percorso a fasi

1. **F0, il passo più piccolo utile:** preset `website-multisection` con `pageModel: 'multi_page'`
   reso come un solo documento: `<section data-andy-page="about" data-title="…">`, una pagina
   visibile alla volta, hash routing. Il menu e il routing li fornisce un modulo di piattaforma
   `pf-site-nav.v1.js` (`Andy.site.navigate`, `Andy.site.pages()`) nel `runtimePlan`, non il
   modello. Non cambia nulla nel modello degli artifact; il prompt si estende con un modulo come
   `ARCADE_PLAYABILITY_MODULE`. Va aggiunto un aggiornamento di `document.title` per sezione.
2. **F1, manifest di navigazione:** `siteManifest-v1` dichiarativo nel snapshot (pagine, titoli,
   ordine, voce di menu), validato in `packages/contracts`. Il menu lo disegna la piattaforma con
   i token di design del progetto, e il proprietario lo modifica senza rigenerare. È un dato di
   build: niente collection Mongo dedicata.
3. **F2, multi-file:** proposta AL-031 per `artifacts.pages[]`. Il publish scrive un file per
   pagina: generazione statica a partire dalle stesse sezioni di F0, così la SEO arriva senza
   cambiare il modo in cui il modello scrive. Servono URL puliti, `sitemap.xml`, la cache di
   `index.html` per ogni `.html` e il selettore di pagina in anteprima. F0 e F1 restano validi:
   F2 cambia come si pubblica, non come si genera.
4. **F3, evoluzione incrementale:** "trasforma la landing in un sito". Una chiamata propone la
   nav (F1); ogni pagina si genera con il CSS e i token estratti dalla landing; "rigenera solo
   questa pagina". Ha senso solo dopo F2, perché richiede l'identità per pagina nel snapshot.

---

## Raccomandazioni, in ordine

| Priorità | Azione | Riferimento |
|---|---|---|
| 1 | Correggere il crash del sandbox (validazione `ObjectId`, `try/catch`, test) | S1 |
| 2 | Cancellazione utente a cascata, con test di assenza di residui | S2 |
| 3 | Quote e TTL su `form_submissions`; TTL dichiarato per ogni capability | S3, §3.3.6 |
| 4 | `/p/media` limitato agli asset pubblici | S4 |
| 5 | Default di `migrate-db-rename.ts` su 27018 e controllo dei database prima di cancellare | §4.2 |
| 6 | Utenze Mongo a privilegio minimo, auth nel compose deploy | S5, §3.3.5 |
| 7 | Test di contratto sullo scope + registro centrale di indici e migrazioni + validatori | §3.3.1-4 |
| 8 | `PublicCapabilityGateway` + runtime unico `window.Andy` (Arcade nel `PlatformRuntimeRegistry`) | §1.4 |
| 9 | Isolamento per sito (subdomain o CSP `sandbox`) **prima** di qualunque token lato client | S6 |
| 10 | Siti: F0 → F1; F2 solo con proposta AL-031 approvata | §5.4 |

## Non verificato

- Il crash S1 era dedotto dal codice e dalla prova del driver, senza riproduzione su un'API in
  esecuzione; la correzione (2026.11.28.1) ha i suoi test.
- La configurazione Mongo delle istanze di produzione, che è fuori dal repository.
- Il contenuto dei file `.env` locali, quindi se un `npm run dev` o un `migrate:db` sull'host
  punterebbero a `localhost:27017`.
- La presenza nel database di indici non dichiarati nel codice (es. email unica in `users`).
- Come il reverse proxy tratta `%2F` nei path dei siti (S9).
