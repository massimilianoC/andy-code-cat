/**
 * Platform privacy page for the forms of published sites (version platform-forms-2026-12-01,
 * apps/api/src/application/forms/defaultFormSettings.ts). Linked by every form whose owner did not
 * set a privacy policy of their own. Changing this text means bumping that version.
 */
export const metadata = { title: "Informativa moduli — Andy Code Cat" };

const VERSION = "platform-forms-2026-12-01";

export default function FormsPrivacyPage() {
    return (
        // Light and standalone (owner, 2026-12-01): a visitor of a site lands here, not an Andy user.
        <div className="min-h-screen bg-[#f7f7fb] text-[#1f2330] [color-scheme:light]">
        <article className="mx-auto max-w-3xl space-y-6 px-5 py-12 text-base leading-relaxed [&_a]:text-[#3730a3] [&_a]:underline">
            <header className="space-y-2">
                <h1 className="text-2xl font-bold">Informativa sul trattamento dei dati inviati tramite i moduli</h1>
                <p className="text-[#5d6275]">
                    Vale per i moduli (contatto, ordine, prenotazione, richiesta di informazioni e simili) presenti nei siti e
                    nelle applicazioni realizzati e pubblicati con la piattaforma Andy Code Cat. Versione {VERSION}.
                </p>
            </header>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">1. Chi è il titolare del trattamento</h2>
                <p>
                    Titolare del trattamento è la persona o l&apos;organizzazione che ha creato, modificato e pubblicato il sito su
                    cui hai compilato il modulo (indicato accanto al modulo come «il gestore di questo sito»). È il
                    titolare a decidere quali dati chiedere, per quali scopi usarli, per quanto tempo conservarli e a chi
                    comunicarli, ed è responsabile dei contenuti del sito e del modulo.
                </p>
                <p>
                    Il titolare ha accettato, al momento della registrazione alla piattaforma, di assumersi questa
                    responsabilità: di trattare i dati raccolti nel rispetto del Regolamento (UE) 2016/679 (GDPR) e della
                    normativa italiana, di informare chi compila i suoi moduli e di rispondere alle sue richieste.
                </p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">2. Il ruolo della piattaforma</h2>
                <p>
                    Andy Code Cat fornisce al titolare lo strumento tecnico con cui il modulo raccoglie e conserva le risposte.
                    Per questi dati agisce per conto del titolare e secondo le sue istruzioni: non li usa per scopi propri, non
                    li vende, non li cede a terzi e non li usa per pubblicità o profilazione. Non decide il contenuto dei siti
                    né le finalità dei moduli, e non risponde dei contenuti pubblicati dal titolare.
                </p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">3. Quali dati vengono trattati</h2>
                <ul className="list-disc space-y-1 pl-5">
                    <li>I dati che scrivi nei campi del modulo (per esempio nome, email, telefono, messaggio, dettagli dell&apos;ordine).</li>
                    <li>La data e l&apos;ora dell&apos;invio, il modulo e la versione del sito da cui è partito.</li>
                    <li>Un codice derivato dal tuo indirizzo IP con una funzione non reversibile, usato solo per limitare abusi e invii automatici; l&apos;indirizzo IP in chiaro non viene conservato.</li>
                    <li>La versione dell&apos;informativa mostrata al momento dell&apos;invio.</li>
                </ul>
                <p>Il modulo non installa cookie e non traccia la tua navigazione.</p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">4. Finalità e basi giuridiche</h2>
                <p>
                    Le finalità le stabilisce il titolare. Di norma i dati servono a rispondere alla tua richiesta o a gestire
                    l&apos;ordine o la prenotazione che hai inviato: la base giuridica è l&apos;esecuzione di misure precontrattuali o
                    di un contratto richiesti da te (art. 6.1.b GDPR) o il legittimo interesse del titolare a rispondere a chi
                    lo contatta (art. 6.1.f). Quando il modulo chiede un consenso specifico (per esempio per ricevere
                    comunicazioni promozionali), quel trattamento si basa sul tuo consenso, che puoi revocare in ogni momento.
                    La protezione da invii automatici e abusi si basa sul legittimo interesse del titolare e della piattaforma.
                </p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">5. Conservazione</h2>
                <p>
                    Le risposte restano a disposizione del titolare finché non le cancella e comunque non oltre il periodo
                    massimo di conservazione previsto dalla piattaforma, trascorso il quale vengono eliminate
                    automaticamente. Se il titolare esporta i dati fuori dalla piattaforma, la conservazione di quella copia è
                    sotto la sua esclusiva responsabilità. Quando il titolare cancella il progetto del sito o il proprio account, le risposte
                    vengono eliminate.
                </p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">6. Dove sono conservati e chi può vederli</h2>
                <p>
                    I dati sono conservati su server situati nell&apos;Unione Europea. Possono vederli il titolare e, solo per
                    esigenze tecniche, di sicurezza o per obbligo di legge, il personale tecnico della piattaforma. Non vengono
                    trasferiti fuori dall&apos;Unione Europea dalla piattaforma.
                </p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">7. I tuoi diritti</h2>
                <p>
                    Puoi chiedere al titolare l&apos;accesso ai tuoi dati, la rettifica, la cancellazione, la limitazione del
                    trattamento, la portabilità e opporti al trattamento basato sul legittimo interesse (artt. 15–22 GDPR),
                    scrivendo al contatto indicato nel sito o accanto al modulo. Se il titolare non risponde, puoi segnalarlo alla
                    piattaforma, che inoltrerà la richiesta. Hai inoltre diritto di proporre reclamo al Garante per la protezione
                    dei dati personali (www.garanteprivacy.it).
                </p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">8. Sicurezza e minori</h2>
                <p>
                    I dati viaggiano cifrati (HTTPS) e sono accessibili solo con autenticazione. I moduli non sono destinati a
                    chi ha meno di 14 anni: se sei minorenne, chiedi a un genitore prima di inviare dati personali.
                </p>
            </section>

            <section className="space-y-2">
                <h2 className="text-lg font-semibold">9. Statistiche di visita anonime</h2>
                <p>
                    Quando apri un sito pubblicato con la piattaforma, il server conta la visita in forma anonima: nessun
                    cookie, nessun identificativo salvato sul tuo dispositivo. Per contare i visitatori unici di una
                    giornata usa per poche ore, solo in memoria, un&apos;impronta calcolata dal tuo indirizzo IP e dal
                    browser con una chiave casuale che cambia ogni giorno e non viene mai salvata; a fine giornata
                    impronta e chiave vengono eliminate. Vengono conservati soltanto totali giornalieri (visualizzazioni,
                    visitatori unici, sito di provenienza, mobile o computer) per 400 giorni, senza parametri degli
                    indirizzi e senza testo dei moduli.
                </p>
            </section>

            <hr />

            <section className="space-y-2 text-[#5d6275]">
                <h2 className="text-base font-semibold text-foreground">English summary</h2>
                <p>
                    The controller of the data you send through a form is the person or organisation that created and
                    published the site (named next to the form); they decide what is collected and why, and are responsible
                    for the site&apos;s content. Andy Code Cat only provides the tool that stores the submissions on their behalf,
                    does not use them for its own purposes, and keeps them in the European Union until the controller deletes
                    them or the platform&apos;s maximum retention ends. To exercise your rights (access, rectification, erasure,
                    restriction, portability, objection) contact the controller; you may also complain to the Italian data
                    protection authority (Garante per la protezione dei dati personali).
                </p>
                <p>
                    Visits to published sites are counted anonymously on the server: no cookies and no stored identifiers.
                    Unique visitors of a day are counted with a fingerprint of IP address and browser made with a random key
                    that changes every day and is never stored; only daily totals are kept, for 400 days.
                </p>
            </section>
        </article>
        </div>
    );
}
