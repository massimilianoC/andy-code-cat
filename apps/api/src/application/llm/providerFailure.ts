import type { LlmProviderCatalog } from "../../domain/entities/LlmCatalog";

/**
 * What a provider's refusal means, in the owner's words, from its HTTP status and body (owner,
 * 2026-12-04: "if something does not work I want the specific error; if the model answers 500 we
 * propose another model"). The provider's own message is quoted, never paraphrased away.
 */
export function describeProviderFailure(provider: string, model: string, status: number, body: string): string {
    const quoted = providerMessageOf(body);
    const said = quoted ? ` Risposta del fornitore: "${quoted}".` : "";
    const who = `${provider}/${model}`;
    if (status === 429) return `Il fornitore ${provider} limita le richieste al modello ${model} in questo momento (HTTP 429).${said}`;
    if (status === 401 || status === 403) return `Il fornitore ${provider} rifiuta la chiave API configurata (HTTP ${status}).${said}`;
    if (status === 404) return `Il fornitore ${provider} non trova il modello ${model} (HTTP 404): forse è stato ritirato.${said}`;
    if (status === 400 || status === 413 || status === 422) return `Il modello ${who} ha rifiutato la richiesta come non valida o troppo grande (HTTP ${status}).${said}`;
    if (status >= 500) return `Il fornitore ${provider} ha un guasto sul modello ${model} (HTTP ${status}): il problema è suo, non della richiesta.${said}`;
    return `Il modello ${who} ha risposto con un errore (HTTP ${status}).${said}`;
}

function providerMessageOf(body: string): string {
    try {
        const parsed = JSON.parse(body) as { message?: unknown; error?: unknown };
        const error = parsed.error as { message?: unknown } | string | undefined;
        const message = typeof parsed.message === "string" ? parsed.message
            : typeof error === "string" ? error
                : typeof error?.message === "string" ? error.message
                    : "";
        return message.trim().slice(0, 200);
    } catch {
        return body.trim().slice(0, 200);
    }
}

/** A status worth one more attempt on the same model: the provider failed, not the request. */
export function isTransientProviderStatus(status: number): boolean {
    return status === 500 || status === 502 || status === 503 || status === 504;
}

/**
 * Up to `limit` other active chat models to try instead of the one that failed: other providers
 * first (a provider outage usually takes its models down together), defaults before the rest.
 */
export function alternativeModels(
    providers: readonly LlmProviderCatalog[],
    failing: { provider: string; model: string },
    limit = 3,
): Array<{ provider: string; model: string; label: string }> {
    const candidates = providers
        .filter((provider) => provider.isActive)
        .flatMap((provider) => provider.models
            .filter((model) => model.isActive && model.capabilities.includes("chat") && !(provider.provider === failing.provider && model.id === failing.model))
            .map((model) => ({ provider: provider.provider, model: model.id, label: model.displayName || model.id, isDefault: model.isDefault, sameProvider: provider.provider === failing.provider })));
    candidates.sort((a, b) => Number(a.sameProvider) - Number(b.sameProvider) || Number(b.isDefault) - Number(a.isDefault));
    return candidates.slice(0, limit).map(({ provider, model, label }) => ({ provider, model, label }));
}

/** The sentence that proposes them, or nothing when there is no other active model. */
export function proposeAlternatives(alternatives: ReadonlyArray<{ provider: string; label: string }>): string {
    if (alternatives.length === 0) return " Non ci sono altri modelli attivi: attivane uno in Superadmin → Modelli e riprova.";
    return ` Riprova scegliendo un altro modello nel box: ${alternatives.map((a) => `${a.label} (${a.provider})`).join(", ")}.`;
}
