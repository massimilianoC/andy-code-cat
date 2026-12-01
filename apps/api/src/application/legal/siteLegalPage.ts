/**
 * The policy page of a published site (packages/contracts/src/siteLegal.ts, owner 2026-12-01):
 * one page, light, readable, no script, with privacy, cookie, statistics and AI sections. It is
 * built from what the deployed version actually does (forms and their fields, Arcade, data lists,
 * third-party resources) and names nobody: the controller is "the operator of this site", unless
 * the owner set a policy of their own in the form settings.
 *
 * Not legal advice: it is the platform's default text, accurate about what the platform does. The
 * operator remains responsible for the site (owner decision 2026-11-30).
 */

export type SiteLegalLanguage = "it" | "en";

export interface SiteLegalFacts {
    siteName: string;
    updatedAt: Date;
    language: SiteLegalLanguage;
    /** Declared forms of the deployed version, with their field labels. */
    forms: Array<{ title: string; fields: string[] }>;
    /** Days a form submission is kept before it is deleted; null when the operator's server decides (ZIP). */
    retentionDays: number | null;
    /** A policy the owner wrote themselves: shown and linked instead of anonymous wording. */
    ownerPolicy?: { controllerName: string; contactEmail: string; url: string };
    /** The game stores scores or saves (Arcade). */
    arcade: boolean;
    /** The site reads content lists (records published by the operator). */
    contentLists: boolean;
    /** Hosts the pages load resources from (fonts, libraries): they receive the visitor's address. */
    thirdPartyHosts: string[];
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

/** https hosts the pages load resources from (scripts, styles, fonts, images), the site's own excluded. */
export function thirdPartyHostsOf(sources: string[], ownHosts: string[] = []): string[] {
    const hosts = new Set<string>();
    // Loaded resources only: src=, <link href=…>, CSS url() and @import (a plain <a href> loads nothing).
    const pattern = /(?:\bsrc\s*=\s*["']?|<link\b[^>]*?\bhref\s*=\s*["']?|url\(\s*["']?|@import\s+["'])https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi;
    for (const source of sources) {
        for (const match of source.matchAll(pattern)) {
            const host = match[1]!.toLowerCase();
            if (!ownHosts.includes(host)) hosts.add(host);
        }
    }
    return [...hosts].sort().slice(0, 20);
}

const TEXT = {
    it: {
        title: "Informativa del sito",
        intro: (site: string) => `Questa pagina spiega quali dati raccoglie il sito «${site}», perché, per quanto tempo e quali sono i tuoi diritti. Vale per tutte le pagine del sito.`,
        toc: { privacy: "Privacy", cookie: "Cookie", stats: "Statistiche", ai: "Contenuti AI" },
        who: "Chi gestisce il sito",
        whoAnon: "Il sito è gestito dal suo titolare (di seguito «il gestore»), che lo ha realizzato e pubblicato con Andy Code Cat. Il gestore è titolare del trattamento dei dati raccolti tramite il sito ed è responsabile dei suoi contenuti.",
        whoOwner: (name: string, email: string) => `Titolare del trattamento: ${name} — contatto: ${email}.`,
        ownerPolicy: "Il gestore ha pubblicato anche una propria informativa:",
        platform: "Andy Code Cat è lo strumento con cui il sito è stato creato e il servizio che lo ospita: tratta i dati solo per conto del gestore e per far funzionare il sito (fornitore tecnico, responsabile del trattamento). Non vende i dati e non li usa per pubblicità.",
        privacy: "Privacy",
        formsIntro: "Quando compili un modulo del sito vengono salvati i dati che inserisci, per rispondere alla tua richiesta:",
        formFields: "campi",
        formsUse: "I dati sono visibili solo al gestore, che può riceverne un avviso per e-mail. Per prevenire abusi viene salvata un'impronta non reversibile del tuo indirizzo IP, non l'indirizzo.",
        formsBasis: "Base giuridica: la tua richiesta (art. 6.1.b GDPR) e, dove chiesto in modo esplicito, il tuo consenso (art. 6.1.a), che puoi revocare in ogni momento.",
        retention: (days: number) => `Conservazione: ${days} giorni dall'invio, poi i dati vengono cancellati automaticamente. Il gestore può cancellarli prima.`,
        retentionOpen: "Conservazione: per il tempo necessario a rispondere alla richiesta, poi i dati vengono cancellati.",
        noForms: "Il sito non ha moduli: non raccoglie dati personali che inserisci tu.",
        arcade: "Gioco: le classifiche conservano il nome o la sigla che scegli e il punteggio; i salvataggi conservano lo stato della partita. Non usare il tuo nome reale se non vuoi che compaia in classifica.",
        lists: "I contenuti mostrati in elenchi (prodotti, articoli, eventi…) sono pubblicati dal gestore e non contengono dati dei visitatori.",
        rights: "I tuoi diritti: accesso, rettifica, cancellazione, limitazione, opposizione e portabilità dei dati (artt. 15–22 GDPR).",
        contactForm: "Per esercitarli, o per qualsiasi domanda sui tuoi dati, scrivi al gestore con il modulo di contatto del sito, indicando che si tratta di una richiesta privacy.",
        contactNone: "Per esercitarli scrivi al gestore usando i recapiti indicati nel sito.",
        complaint: "Hai anche diritto di presentare reclamo al Garante per la protezione dei dati personali (garanteprivacy.it).",
        cookie: "Cookie",
        cookieText: "Il sito non usa cookie di profilazione, pubblicitari o di terze parti per tracciarti, quindi non ti chiede il consenso. Può usare soltanto strumenti tecnici necessari al funzionamento (per esempio la memoria locale del browser per preferenze o salvataggi di gioco), che restano sul tuo dispositivo.",
        thirdParty: "Per mostrare le pagine il browser scarica alcune risorse (caratteri, librerie, immagini) da questi servizi esterni, che ricevono il tuo indirizzo IP come avviene per qualsiasi sito:",
        stats: "Statistiche",
        statsText: "Il sito conta le visite in forma anonima, lato server e senza cookie: pagine viste, provenienza generica (per esempio un motore di ricerca), tipo di dispositivo, eventuali errori tecnici. Gli indirizzi IP non vengono salvati; i visitatori sono contati giorno per giorno con un'impronta che cambia ogni giorno e non viene conservata, quindi non è possibile riconoscerti né seguirti tra un giorno e l'altro. Il gestore vede solo totali.",
        ai: "Contenuti generati con l'intelligenza artificiale",
        aiText: "Il sito è stato realizzato con l'aiuto di sistemi di intelligenza artificiale: testi, immagini e codice possono essere stati generati o modificati dall'AI e poi rivisti dal gestore, che ne resta responsabile. Lo indichiamo per trasparenza (Regolamento UE 2024/1689, art. 50). Il sito non prende decisioni automatizzate che abbiano effetti giuridici su di te.",
        updated: (date: string) => `Ultimo aggiornamento: ${date}.`,
        made: "Pagina generata da Andy Code Cat in base a ciò che il sito fa davvero.",
    },
    en: {
        title: "Site policy",
        intro: (site: string) => `This page explains what data the site “${site}” collects, why, for how long and what your rights are. It applies to every page of the site.`,
        toc: { privacy: "Privacy", cookie: "Cookies", stats: "Statistics", ai: "AI content" },
        who: "Who runs the site",
        whoAnon: "The site is run by its owner (“the operator”), who built and published it with Andy Code Cat. The operator is the controller of the data collected through the site and is responsible for its content.",
        whoOwner: (name: string, email: string) => `Data controller: ${name} — contact: ${email}.`,
        ownerPolicy: "The operator has also published a policy of their own:",
        platform: "Andy Code Cat is the tool the site was built with and the service hosting it: it processes data only on the operator's behalf and to run the site (technical provider, data processor). It does not sell data or use it for advertising.",
        privacy: "Privacy",
        formsIntro: "When you fill in a form on the site, what you enter is saved so that your request can be answered:",
        formFields: "fields",
        formsUse: "Only the operator sees the data, and may receive an e-mail notice of it. To prevent abuse a non-reversible fingerprint of your IP address is stored, not the address.",
        formsBasis: "Legal basis: your request (art. 6(1)(b) GDPR) and, where explicitly asked, your consent (art. 6(1)(a)), which you can withdraw at any time.",
        retention: (days: number) => `Retention: ${days} days from submission, then the data is deleted automatically. The operator may delete it earlier.`,
        retentionOpen: "Retention: as long as needed to answer the request, then the data is deleted.",
        noForms: "The site has no forms: it collects no personal data you type in.",
        arcade: "Game: leaderboards keep the name or initials you choose and your score; saves keep the state of the game. Do not use your real name if you do not want it on a leaderboard.",
        lists: "Content shown in lists (products, articles, events…) is published by the operator and holds no visitor data.",
        rights: "Your rights: access, rectification, erasure, restriction, objection and portability (arts. 15–22 GDPR).",
        contactForm: "To exercise them, or for any question about your data, write to the operator with the site's contact form, saying it is a privacy request.",
        contactNone: "To exercise them, write to the operator using the contact details on the site.",
        complaint: "You may also lodge a complaint with your data protection authority.",
        cookie: "Cookies",
        cookieText: "The site uses no profiling, advertising or third-party tracking cookies, so it does not ask for consent. It may only use technical means needed to work (for example the browser's local storage for preferences or game saves), which stay on your device.",
        thirdParty: "To show the pages, your browser downloads some resources (fonts, libraries, images) from these external services, which receive your IP address as with any website:",
        stats: "Statistics",
        statsText: "The site counts visits anonymously, on the server and without cookies: pages viewed, general origin (for example a search engine), device type, technical errors. IP addresses are not stored; visitors are counted day by day with a fingerprint that changes every day and is not kept, so you cannot be recognised or followed from one day to the next. The operator sees totals only.",
        ai: "AI-generated content",
        aiText: "The site was made with the help of artificial intelligence systems: texts, images and code may have been generated or edited by AI and then reviewed by the operator, who remains responsible for them. We say so for transparency (EU Regulation 2024/1689, art. 50). The site makes no automated decisions with legal effects on you.",
        updated: (date: string) => `Last updated: ${date}.`,
        made: "Page generated by Andy Code Cat from what the site actually does.",
    },
} as const;

const STYLE = `:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f7f7fb;color:#1f2330;font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:46rem;margin:0 auto;padding:2.5rem 1.25rem 4rem}h1{font-size:1.9rem;line-height:1.2;margin:0 0 .5rem}h2{font-size:1.25rem;margin:2.25rem 0 .5rem;padding-top:.5rem;border-top:1px solid #e3e4ee}h3{font-size:1rem;margin:1.25rem 0 .25rem}p,li{margin:.4rem 0}ul{padding-left:1.25rem}nav{display:flex;flex-wrap:wrap;gap:.5rem;margin:1.25rem 0 0}nav a{border:1px solid #d6d8e6;border-radius:999px;padding:.25rem .85rem;color:#3730a3;text-decoration:none;background:#fff}nav a:hover{background:#eef0ff}a{color:#3730a3}.muted{color:#5d6275;font-size:.9rem}.box{background:#fff;border:1px solid #e3e4ee;border-radius:.75rem;padding:1rem 1.25rem;margin:1rem 0}code{font-size:.9em}`;

export function renderSiteLegalPage(facts: SiteLegalFacts): string {
    const t = TEXT[facts.language];
    const e = escapeHtml;
    const date = facts.updatedAt.toLocaleDateString(facts.language === "it" ? "it-IT" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
    const who = [
        `<p>${e(t.whoAnon)}</p>`,
        facts.ownerPolicy ? `<p>${e(t.whoOwner(facts.ownerPolicy.controllerName, facts.ownerPolicy.contactEmail))}</p><p>${e(t.ownerPolicy)} <a href="${e(facts.ownerPolicy.url)}" rel="noopener">${e(facts.ownerPolicy.url)}</a></p>` : "",
        `<p>${e(t.platform)}</p>`,
    ].join("");
    const forms = facts.forms.length
        ? [
            `<p>${e(t.formsIntro)}</p>`,
            `<ul>${facts.forms.map((form) => `<li><strong>${e(form.title)}</strong>${form.fields.length ? ` — ${e(t.formFields)}: ${e(form.fields.join(", "))}` : ""}</li>`).join("")}</ul>`,
            `<p>${e(t.formsUse)}</p>`,
            `<p>${e(t.formsBasis)}</p>`,
            `<p>${e(facts.retentionDays ? t.retention(facts.retentionDays) : t.retentionOpen)}</p>`,
        ].join("")
        : `<p>${e(t.noForms)}</p>`;
    const contact = facts.ownerPolicy
        ? `<p>${e(t.whoOwner(facts.ownerPolicy.controllerName, facts.ownerPolicy.contactEmail))}</p>`
        : `<p>${e(facts.forms.length ? t.contactForm : t.contactNone)}</p>`;
    const hosts = facts.thirdPartyHosts.length
        ? `<p>${e(t.thirdParty)}</p><ul>${facts.thirdPartyHosts.map((host) => `<li><code>${e(host)}</code></li>`).join("")}</ul>`
        : "";
    return `<!doctype html>
<html lang="${facts.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${e(t.title)} — ${e(facts.siteName)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${e(t.title)}</h1>
<p class="muted">${e(facts.siteName)}</p>
<p>${e(t.intro(facts.siteName))}</p>
<nav aria-label="${e(t.title)}"><a href="#privacy">${e(t.toc.privacy)}</a><a href="#cookie">${e(t.toc.cookie)}</a><a href="#stats">${e(t.toc.stats)}</a><a href="#ai">${e(t.toc.ai)}</a></nav>
<h2 id="who">${e(t.who)}</h2>
${who}
<h2 id="privacy">${e(t.privacy)}</h2>
${forms}
${facts.arcade ? `<p>${e(t.arcade)}</p>` : ""}
${facts.contentLists ? `<p>${e(t.lists)}</p>` : ""}
<div class="box"><p>${e(t.rights)}</p>${contact}<p>${e(t.complaint)}</p></div>
<h2 id="cookie">${e(t.cookie)}</h2>
<p>${e(t.cookieText)}</p>
${hosts}
<h2 id="stats">${e(t.stats)}</h2>
<p>${e(t.statsText)}</p>
<h2 id="ai">${e(t.ai)}</h2>
<p>${e(t.aiText)}</p>
<p class="muted">${e(t.updated(date))} ${e(t.made)}</p>
</main>
</body>
</html>`;
}
