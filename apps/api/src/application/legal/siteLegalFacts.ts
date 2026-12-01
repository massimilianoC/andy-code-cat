import { collectionsOf, formsManifestOf, resolveAndyRuntimePlan, type ServiceManifest } from "@andy-code-cat/contracts";
import type { ProjectFormSettings } from "../../domain/entities/Project";
import { usesPlatformPrivacyNotice } from "../forms/defaultFormSettings";
import { thirdPartyHostsOf, type SiteLegalFacts, type SiteLegalLanguage } from "./siteLegalPage";

/**
 * What the policy page says, from the deployed version and the owner's form settings (pure).
 * Language: `requested` when valid, else the version's `<html lang>`, else Italian.
 */
export function siteLegalFactsOf(input: {
    siteName: string;
    updatedAt: Date;
    artifacts: { html?: string; css?: string; js?: string };
    serviceManifest?: ServiceManifest | null;
    formSettings?: ProjectFormSettings;
    retentionDays: number | null;
    ownHosts?: string[];
    requestedLanguage?: string;
}): SiteLegalFacts {
    const html = input.artifacts.html ?? "";
    const declared = /<html\b[^>]*\blang\s*=\s*["']?([a-z]{2})/i.exec(html)?.[1]?.toLowerCase();
    const requested = input.requestedLanguage?.toLowerCase();
    const language: SiteLegalLanguage = requested === "en" || requested === "it"
        ? requested
        : declared === "en" ? "en" : "it";
    const forms = (formsManifestOf(input.serviceManifest)?.forms ?? []).map((form) => ({
        title: form.title,
        fields: form.steps.flatMap((step) => step.fields)
            .filter((field) => field.type !== "hidden_context")
            .map((field) => field.label),
    }));
    const plan = resolveAndyRuntimePlan({ sources: [html, input.artifacts.js ?? ""], forms: null });
    const notice = input.formSettings?.privacyNotice;
    return {
        siteName: input.siteName,
        updatedAt: input.updatedAt,
        language,
        forms,
        retentionDays: input.retentionDays,
        ...(notice && !usesPlatformPrivacyNotice(notice)
            ? { ownerPolicy: { controllerName: notice.controllerName, contactEmail: notice.contactEmail, url: notice.url } }
            : {}),
        arcade: Boolean(plan?.modules.some((module) => module.id === "arcade")),
        contentLists: collectionsOf(input.serviceManifest).length > 0,
        thirdPartyHosts: thirdPartyHostsOf([html, input.artifacts.css ?? ""], input.ownHosts),
    };
}
