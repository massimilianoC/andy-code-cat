/**
 * Can a background run start now? Checked when the run is requested, so the person gets the reason
 * at once instead of a run that stays queued with no error (owner, 2026-12-04):
 * - a worker must have shown a sign of life recently;
 * - the provider the generation will use must have its API key.
 */
import { env } from "../../config";
import { HttpError } from "../../presentation/http/errors/httpError";
import { resolveComposerCascade } from "../llm/catalogModels";
import { getProviderStatus } from "../llm/providerAuth";
import type { GetLlmCatalog } from "../use-cases/GetLlmCatalog";

export { isWorkerOnline, WORKER_STALE_MS } from "./workerLiveness";

export function workerOfflineError(): HttpError {
    return new HttpError("No background worker is running", {
        statusCode: 503,
        code: "BACKGROUND_WORKER_OFFLINE",
        userMessage: "Il servizio che esegue le generazioni in background non è attivo, quindi la richiesta non partirebbe. Riprova tra qualche minuto; se continua, avvisa l'amministratore.",
    });
}

export async function assertProviderReady(getLlmCatalog: GetLlmCatalog, requested: { provider?: string; model?: string }): Promise<void> {
    const catalog = await getLlmCatalog.execute();
    const { providerCatalog } = resolveComposerCascade({
        providers: catalog.providers,
        requestedProvider: requested.provider,
        requestedModel: requested.model,
        envDefaultProvider: env.LLM_DEFAULT_PROVIDER,
    });
    if (!providerCatalog) {
        throw new HttpError("No active LLM provider", {
            statusCode: 503,
            code: "LLM_PROVIDER_UNAVAILABLE",
            userMessage: "Nessun modello di generazione è attivo: avvisa l'amministratore.",
        });
    }
    const status = getProviderStatus(providerCatalog.provider, providerCatalog.authType);
    if (!status.hasApiKeyConfigured) {
        throw new HttpError(`Missing API key for provider ${providerCatalog.provider}`, {
            statusCode: 503,
            code: "LLM_PROVIDER_API_KEY_MISSING",
            userMessage: `La generazione non può partire: il provider ${providerCatalog.provider} non ha una chiave API configurata. Avvisa l'amministratore.`,
            details: { provider: providerCatalog.provider, keyEnvironmentVariable: status.keyEnvironmentVariable },
        });
    }
}
