# SEO for published sites

**Status:** Phase 1 implemented (2026-12-09): head tags, one indexed address, robots.txt and
sitemap.xml, Hub SEO tab. llms.txt and the later phases are still planned.
**Analysis:** read-only plan of 2026-12-07 (below, kept in Italian as written), plus the owner's
decisions, which take precedence over the plan where they differ.

## Owner decisions (2026-12-09)

1. **Indexable by default:** new published sites are indexable (the owner can turn it off per project).
2. **One indexed address per site: the installation's publication domain.** Every site is indexed only on
   its third-level address on the publication domain configured for the installation
   (`{label}.<publication domain>`, subdomain mode). Another installation on other domains indexes its
   sites on its own publication domain. Exactly one indexed address per site: the canonical points to it;
   every other address (`/p/{id}/`, `/{slug}/` path addresses, the beta/preview host, sub-folders) answers
   `X-Robots-Tag: noindex` and carries the canonical. No 301 redirects. In path mode (no publication
   domain) nothing is indexable until a publication domain is configured.
3. **Metadata are exposed, not confirmed.** No approval step: the platform computes title, description and
   the other tags, the owner can edit them. They are recomputed on every saved version and at publish,
   unless the owner set an override; an explicit "publish metadata" action re-renders the live site.
   Never put the user's raw prompt (`sourceRequest`) in a public description: fall back to the next
   source instead.
4. **Sites already published:** keep the metadata they have; missing ones are filled by the next
   generation or publish. No backfill (alpha).
5. **Who writes what (least impact):** the generating model already writes `<title>` and, with a few
   lines in the EXISTING generation instructions (no new prompt path, PP-024–029), a meta description;
   the platform writes canonical, Open Graph/twitter, robots, JSON-LD, sitemap and robots.txt, and wins
   on those. No extra LLM call.
6. **llms.txt:** as in the plan (served, readers counted per bot, not sold as SEO) — later phase.
7. **SEO tab in the Project Hub** exposing every tag the site will carry, editable by the owner (overrides);
   it also completes older projects by hand.

## As built (phase 1, 2026-12-09)

**One resolver for the indexed address.** `sitePublicationAddress({ deployment, publicSitesConfig,
siteDomain? }) → { canonicalUrl | null, indexableHost | null }` (`apps/api/src/application/seo/siteSeo.ts`)
is the only place that knows which address is indexed. It is called by the head builder, by the
`X-Robots-Tag` / `Link` headers, by robots.txt and by sitemap.xml. Today it returns
`https://{label}.{publicDomain}[:port]/` in subdomain mode and nulls in path mode; `siteDomain` is
the hook for the planned per-user publication domains (a site's own domain overrides the configured
one, callers unchanged). It reads the configuration and the stored label, never a request's Host.

**No flag (Rule Zero).** The old plan's `PlatformConfig.seo.enabled` was not added: one path.

**Installation-wide noindex (staging).** `PlatformConfig.seo.indexing` (default true, /admin/config → Motori di ricerca, PATCH `seo`) is an input of the same resolver, not a second path: false makes `sitePublicationAddress` return no indexable host (`instanceNoindex`), so every site's head is `noindex` (reason `instance`), every site response `X-Robots-Tag: noindex`, robots.txt `Disallow: /`, no sitemap; a change re-renders every live head (`rerenderAllLive("platform-seo-config")`); the web reads it from the public `GET /v1/platform/indexing` (cached 60 s) and answers the app origin with `X-Robots-Tag: noindex, nofollow` and a `Disallow: /` robots.txt (`apps/web/middleware.ts`, `app/robots.txt/route.ts`; 503 while never readable).

**Computed on demand, never stored.** The computed metadata are a pure function of the project, the
version and the configuration (`computeSiteSeo`); the publish and the Hub view call the same
functions, so "recomputed on every saved version" holds without a stored copy that could go stale.
Only the owner's overrides are stored: `Project.seo { title?, description?, imageAssetId?, indexable? }`
(absent `indexable` = true).

- **Title:** override → the version's `<title>` unless generic → project name unless generic → first `<h1>`.
- **Description:** override → the version's meta description unless generic → the siteMeta synopsis
  only when it did not come from `sourceRequest` (`siteMeta.synopsisFrom`, new) → h1 + first
  paragraph, cut at 160 → none.
- **Language:** `<html lang>` → `outputLanguage` → `siteMeta.language`.
- **og:image:** override asset → cover asset → the version's screenshot → none (`twitter:card`
  `summary`). The image is copied into the site as `og-image.{ext}` (≤5 MB, jpeg/png/webp/gif) and
  referenced absolutely, because published media URLs are rewritten after the head is built.
- **JSON-LD by preset:** arcade presets `VideoGame`, slideshow/keynote
  `PresentationDigitalDocument`, everything else a `WebSite` + `WebPage` graph. Serialized with
  `< > &` and U+2028/2029 escaped.

**Head injection.** `buildSeoHead` (pure) → `injectSeoHead`, run in `PublishProject.renderSite` after
post-processing and the version hash, before `injectGovernanceHtml`. Every tag carries `data-andy-seo`;
the model's own title, description, robots, canonical, og:*, twitter:* and JSON-LD in `<head>` are set
aside as `<template data-andy-seo-was="…">` (the platform wins), and `<html>` gets
`lang data-andy-seo-lang` only when it has none. `stripSiteSeo` (contracts) is the exact inverse and
runs first in `stripPlatformDelivery` (`removed.seo`). Not in preview, ZIP export, hashes or
conformance. The scanner (version 2) warns `SEO_PLATFORM_TAG` when a version writes tags the platform
owns.

**Addresses.** The canonical host answers with `Link: <canonical>; rel="canonical"`; every other
address of the site (`/p/{id}/`, `/{slug}/`, the publishId subdomain, the sites origin, files)
answers `X-Robots-Tag: noindex` plus the same `Link`. A non-indexable project, or path mode, is
noindex everywhere. No 301.

**robots.txt / sitemap.xml.** Served per site on its subdomain: on the canonical host of an
indexable site `Allow: /` + `Sitemap:`, and a one-URL sitemap; everywhere else `Disallow: /` and
sitemap 404. The sites origin answers `/robots.txt` with `Disallow: /` (when a reverse proxy serves
that host, it must pass `/robots.txt` to the API). `.txt` and `.xml` were added to the MIME map.

**Re-render without a new version.** `PublishProject.rerenderLive` rewrites the live files from the
same snapshot (no history entry) after a slug change, an SEO override change, the explicit action,
and — for every live site, `rerenderAllLive` — after a change of the public-sites configuration
(admin PATCH and `set-public-sites`). No backfill.

**API.** `GET /v1/projects/:projectId/seo` (overrides, every computed tag with its source, whether
the live page is in sync), `PUT` (overrides; null clears; re-renders the live head and answers
`metadataRendered`), `POST …/seo/rerender` ("Aggiorna metadati pubblicati", 409
`SITE_NOT_PUBLISHED`). Owner only (auth + sandbox on each route).

**Prompt.** One line in Layer A (`buildBaseConstraintsLayer`): the model writes a specific `<title>`
(<60) and meta description (<160) in the output language and no canonical/robots/OG/Twitter/JSON-LD.
No new prompt path (PP-024–029).

**Hub.** Tab SEO (`HubSeoTab`, PROJECT_HUB_SPEC.md §3).

**Tests.** `apps/api/src/application/seo/__tests__/siteSeo.test.ts` (precedence, raw prompt never
used, escaping, JSON-LD, round trip, resolver, headers, robots/sitemap, image choice),
`apps/api/src/presentation/http/routes/__tests__/siteSeo.e2e.test.ts` (publish → head and headers
per address, override → re-render, non-indexable, path mode, another account refused),
`packages/contracts/src/__tests__/siteSeo.contract.test.ts`.

---

# Piano SEO + crawler AI per i siti pubblicati (Fable, sola lettura, 2026-12-07)

## Stato verificato
- Oggi nessun tag SEO: niente canonical, og:, JSON-LD, sitemap, robots.txt né llms.txt. L'unico `noindex` è sulla pagina legale.
- Publish (`PublishProject.ts`, `execute` 347-384 e `republish` 437-472). La sequenza è: conformità → servizi → postProcess → `injectVersionHash` → `injectGovernanceHtml` → scrittura dei file. `injectGovernanceHtml` (178-249) è il precedente da seguire: inietta dopo i servizi, quindi fuori dal round-trip del gate.
- Lo stesso `index.html` viene servito su `/p/{id}/`, `/{slug}/` e sul sottodominio, quindi ogni sito ha contenuti duplicati. Oggi gli header sono solo CSP, ETag e Cache-Control.
- In modalità sottodominio `/robots.txt`, `/sitemap.xml` e `/llms.txt` passano già il gate, ma danno 404. In `MIME_MAP` mancano `.txt` e `.xml`.
- Il cambio di slug copia la cartella senza rigenerare l'HTML.
- **Rischio privacy:** la sinossi derivata dal brief può ricadere su `sourceRequest`, cioè il prompt grezzo dell'utente (`deriveSiteMeta.ts:17`). Non deve finire in `meta description` senza conferma.

## Cosa vale davvero
| Elemento | Valore | Decisione |
|---|---|---|
| title, meta description | alto | sì |
| canonical (HTML + header Link) | alto: ogni sito ha 2-3 indirizzi | sì |
| html lang | medio | solo se manca |
| Open Graph + twitter:card | alto per le anteprime social, nullo per il ranking | sì |
| og:image con dimensioni e alt | medio | sì |
| JSON-LD (WebSite + tipo dal preset) | medio-basso; letto da Bing e dagli answer engine | sì, minimale |
| robots.txt | medio | sì |
| X-Robots-Tag | alto per beta e opt-out | sì |
| sitemap.xml | basso (un solo URL), ma `lastmod` utile | sì, costo quasi zero |
| llms.txt | incerto: nessun grande crawler lo usa dichiaratamente, Google ha detto di no | sì, senza venderlo come SEO |
| llms-full.txt | basso | fase 4 |
| meta keywords, revisit-after, author | zero | no |
| hreflang, FAQPage, Organization non verificate | zero o rischioso | no |

Limite: con l'HTML unico e l'hash routing, Google indicizza un solo URL e un solo titolo.

## Da dove vengono i valori
| Campo | Precedenza |
|---|---|
| title | override owner → `<title>` del modello se non generico → nome del progetto → h1 |
| description | override → sinossi `source=user` → sinossi dal brief solo dopo conferma → meta del modello → h1 + primo paragrafo (≤160) |
| og:image | override → cover del progetto → miniatura copiata come `og.jpg` → nessuna (card `summary`) |
| lingua | `html lang` → `outputLanguage` → `siteMeta.language` |
| schema.org | videogame → VideoGame; slideshow → PresentationDigitalDocument; altri → WebSite + WebPage |

Nuovo campo `Project.seo` `{title?, description?, imageAssetId?, indexable}`, dato del progetto e mai della versione. Nell'Hub arriva una scheda "Anteprima su Google e social".

## Dove iniettare
- **HTML al publish:** un builder puro `buildSeoHead`, chiamato prima di `injectGovernanceHtml`.
  - Non tocca anteprima, ZIP, hash né round-trip.
  - I tag portano `data-andy-seo` e vengono rimossi da `stripPlatformDelivery`.
- **Ruoli:** l'LLM scrive solo `<title>` (ed eventualmente la meta description). La piattaforma scrive canonical, og:, twitter:, robots e JSON-LD, e prevale. Lo scanner segnala con un avviso quando il modello li scrive lui.
- **URL assoluti:** calcolati al publish. Serve `rerenderDeployment` (stesso snapshot, nessuna voce nello storico) quando cambiano slug, siteMeta/seo o la configurazione dei siti pubblici.
- **Header al serving:**
  - `Link rel=canonical` sempre;
  - `X-Robots-Tag: noindex` se il sito non è indicizzabile, sull'indirizzo beta e sulla pagina legale.
- **Indirizzi duplicati:** su `/p/{id}/` solo canonical verso l'indirizzo preferito, senza noindex. Il redirect 301 resta una decisione aperta.
- **robots.txt, sitemap.xml, llms.txt:**
  - in modalità sottodominio sono file statici;
  - in modalità path usano `/{slug}/sitemap.xml` e `/{slug}/llms.txt`;
  - `robots.txt` è uno solo, alla radice dell'host dei siti;
  - nessun indice globale delle sitemap;
  - nginx deve inoltrare `/robots.txt` all'API.

## Nuovi marcatori
Si preferiscono quelli derivati in modo deterministico.
- `data-andy-description` sulle pagine: da rimandare allo split.
- Un h1 per pagina, landmark, alt e `lang` sono già nel prompt a11y: servono solo i controlli nello scanner.
- Una riga di prompt (circa 30 token): «scrivi `<title>` e una meta description specifici; canonical, og, robots e JSON-LD li aggiunge la piattaforma».

## Sicurezza
- **Escaping:** helper unico per gli attributi. Nel JSON-LD, escape di `<`, `>`, `&`, U+2028 e U+2029, così `</script>` non chiude il blocco.
- **Canonical:** solo da configurazione e slug validato, mai dall'header Host. Rifiutare CR e LF.
- **Dati privati:** mai email, userId o projectId nel markup.
- **og:image:** solo asset immagine del progetto.
- **Rotte:** nessuna nuova rotta sull'origin dell'app.

## Anti-regressione
- **Test:**
  - unit di `buildSeoHead`, con payload ostili;
  - round-trip di conformità;
  - golden HTML per preset;
  - route con header e file nelle due modalità;
  - re-render dopo il cambio di slug;
  - e2e di publish con JSON-LD.
- **Flag:** `PlatformConfig.seo.enabled`. I siti esistenti cambiano solo al republish o con un backfill esplicito.
- **Effetti attesi:** nessuno su a11y, analytics e form. L'ETag cambia una volta.

## Misura
- **Strumenti esterni:** Search Console, Bing Webmaster, Rich Results Test, debugger di Facebook e LinkedIn.
- **Log interni:** classificazione dei bot (Googlebot, Bingbot, GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot) e conteggio delle richieste a robots, sitemap e llms. Così si vede con dati reali se llms.txt viene letto.
- **Hub:** checklist "SEO pronto".

## Fasi
| Fase | Contenuto | Durata |
|---|---|---|
| 1 | `Project.seo`, `buildSeoHead` (title, description, canonical, OG/Twitter, lang), iniezione, strip, header, test | 3-4 gg |
| 2 | `rerenderDeployment`, robots/sitemap/llms, MIME, nginx | 3 gg |
| 3 | JSON-LD per preset, og:image da cover o miniatura, scheda Hub con conferma della sinossi, controlli scanner, riga di prompt | 3-4 gg |
| 4 | Classificazione dei bot, llms-full.txt, spec `SITE_SEO_SPEC.md` | 2 gg |

## Decisioni per l'owner
1. I siti nuovi sono indicizzabili di default? E i giochi?
2. `/p/{id}/` quando c'è uno slug: solo canonical (consigliato) o redirect 301?
3. Indirizzo beta in noindex (consigliato)?
4. La sinossi dal brief richiede conferma prima della pubblicazione (consigliato)?
5. Indice globale delle sitemap: no (consigliato) o opt-in?
6. Backfill dei siti già pubblicati, o solo al republish?
7. Campo di verifica per Search Console in `Project.seo`?
