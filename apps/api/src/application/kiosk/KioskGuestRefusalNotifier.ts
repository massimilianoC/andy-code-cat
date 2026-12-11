/**
 * The kiosk owner learns why guests are being turned away (C2, ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md
 * §10.8; KIOSK_MODE.md). The guest only ever reads a neutral "temporarily unavailable"; the owner
 * gets the real reason through the existing notification channel (SystemNotifier), **at most once
 * per kiosk per hour**, whatever the reason and whichever process (API or worker) saw it.
 */
import type { Kiosk } from "../../domain/entities/Kiosk";
import type { CreateSystemNotificationInput } from "../../domain/repositories/SystemNotificationRepository";
import type { NotificationThrottleRepository } from "../../domain/repositories/NotificationThrottleRepository";

/** Why a guest was refused: one of the kiosk's caps, or the owner's prepaid credit. */
export type KioskGuestRefusalReason =
    | "rejected_kiosk_spend_cap"
    | "rejected_ip_spend_cap"
    | "rejected_kiosk_quota"
    | "rejected_balance"
    | "rejected_insufficient_credit"
    | "rejected_blocked"
    | "rejected_check_failed"
    | "rejected_not_priced";

/** The window of the owner's notice: one per kiosk per hour. */
export const KIOSK_GUEST_REFUSAL_NOTICE_MS = 60 * 60_000;

export interface KioskGuestRefusalNotifierDeps {
    throttle: NotificationThrottleRepository;
    emit(input: CreateSystemNotificationInput): Promise<unknown>;
    now(): Date;
}

function reasonText(kiosk: Pick<Kiosk, "title" | "settings">, reason: KioskGuestRefusalReason, networkCapEur?: number): string {
    const name = `«${kiosk.title}»`;
    switch (reason) {
        case "rejected_kiosk_spend_cap":
            return `Gli ospiti del kiosk ${name} hanno raggiunto il tetto di spesa del mese (${kiosk.settings.guestMonthlySpendCapEur.toFixed(2)} €). `
                + "Le loro nuove richieste sono sospese fino al mese prossimo, o finché non alzi il tetto nelle impostazioni del kiosk.";
        case "rejected_ip_spend_cap":
            return `Una rete da cui si usa il kiosk ${name} ha raggiunto il tetto di spesa giornaliero per rete`
                + `${networkCapEur !== undefined ? ` (${networkCapEur.toFixed(2)} €)` : ""}: le richieste degli ospiti da quella rete sono sospese fino a domani. `
                + "Chi usa la stessa connessione (per esempio un totem, una scuola o un ufficio) è sospeso allo stesso modo.";
        case "rejected_kiosk_quota":
            return `Gli ospiti del kiosk ${name} hanno usato tutte le creazioni del mese (${kiosk.settings.guestMonthlyCreations}). `
                + "Le nuove creazioni riprendono il mese prossimo, o subito se alzi il limite nelle impostazioni del kiosk.";
        case "rejected_balance":
        case "rejected_insufficient_credit":
            return `I crediti di servizio del tuo account sono finiti: gli ospiti del kiosk ${name} non possono creare. Serve una ricarica per riattivarlo.`;
        case "rejected_blocked":
            return `Le operazioni a pagamento del tuo account sono sospese: gli ospiti del kiosk ${name} non possono creare. Per informazioni contatta l'assistenza.`;
        case "rejected_not_priced":
            return `Il modello usato dal kiosk ${name} non ha un prezzo configurato e non si può usare con i crediti di servizio. Scegli un altro modello o contatta l'assistenza.`;
        case "rejected_check_failed":
            return `Non è stato possibile verificare i crediti di servizio del tuo account: gli ospiti del kiosk ${name} sono stati respinti per qualche istante.`;
    }
}

export class KioskGuestRefusalNotifier {
    constructor(private readonly deps: KioskGuestRefusalNotifierDeps) { }

    /**
     * Tells the owner, unless the kiosk had a notice for the same reason in the last hour: a second
     * reason (the balance after the kiosk's cap, say) is news and is told (review should-fix 7).
     * Never throws.
     */
    async notify(kiosk: Pick<Kiosk, "id" | "ownerUserId" | "title" | "settings">, reason: KioskGuestRefusalReason, facts: { networkCapEur?: number } = {}): Promise<boolean> {
        try {
            const now = this.deps.now();
            const free = await this.deps.throttle.tryAcquire(`kiosk-guest-refused:${kiosk.id}:${reason}`, new Date(now.getTime() + KIOSK_GUEST_REFUSAL_NOTICE_MS), now);
            if (!free) return false;
            await this.deps.emit({
                projectId: kiosk.id,
                userId: kiosk.ownerUserId,
                audience: "user",
                domain: "system",
                severity: "warning",
                title: `Kiosk ${kiosk.title}: richieste degli ospiti respinte`,
                message: reasonText(kiosk, reason, facts.networkCapEur),
                sourceEventType: "kiosk_guest_refused",
                metadata: { kioskId: kiosk.id, reason },
            });
            return true;
        } catch (error) {
            console.warn("[kiosk-guest] owner notice not written", { kioskId: kiosk.id, reason, error: error instanceof Error ? error.message : String(error) });
            return false;
        }
    }
}
