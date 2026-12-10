"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateCostRates, type CostRatesDto, type ResourceTypeCostPolicyDto } from "@/lib/api/cost";
import { cn } from "@/lib/utils";
import { COST_TYPE_GROUPS, cleanPerType } from "./costPolicy";
import { SaveBar } from "./SaveBar";

type RateForm = Partial<CostRatesDto>;
type PerTypeForm = Record<string, Partial<ResourceTypeCostPolicyDto>>;

const GLOBAL_FIELDS = [
    { id: "g-usd", key: "usdToEurRate", placeholder: "0.92" },
    { id: "g-markup", key: "platformMarkupPct", placeholder: "0.10 = 10%" },
    { id: "g-infra", key: "infraCostPct", placeholder: "0.05 = 5%" },
    { id: "g-token", key: "textEurPer1kTokens", placeholder: "0.005" },
    { id: "g-img", key: "imageEurPerAsset", placeholder: "0.10" },
    { id: "g-vid", key: "videoEurPerAsset", placeholder: "0.20" },
] as const;

function initialRates(rates: CostRatesDto | null): RateForm {
    if (!rates) return {};
    return {
        usdToEurRate: rates.usdToEurRate,
        platformMarkupPct: rates.platformMarkupPct,
        infraCostPct: rates.infraCostPct,
        textEurPer1kTokens: rates.textEurPer1kTokens,
        imageEurPerAsset: rates.imageEurPerAsset,
        videoEurPerAsset: rates.videoEurPerAsset,
    };
}

const numberOrUndefined = (value: string) => (value === "" ? undefined : Number(value));
const asText = (value: number | undefined) => (value !== undefined ? String(value) : "");

/**
 * Tariffe e ricarichi (the classic Platform page's "Cost Policy", same fields and same save):
 * global values as settings rows, then one table for every per-type override, grouped by kind.
 * An empty cell inherits the global value shown as placeholder. One save bar.
 */
export function CostPolicyEditor({ rates }: { rates: CostRatesDto | null }) {
    const { t } = useTranslation();
    const [baseline, setBaseline] = useState<{ rates: RateForm; perType: PerTypeForm }>(() => ({ rates: initialRates(rates), perType: rates?.perType ?? {} }));
    const [rateForm, setRateForm] = useState<RateForm>(baseline.rates);
    const [perTypeForm, setPerTypeForm] = useState<PerTypeForm>(baseline.perType);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Each save appends a new rate-card version (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.2).
    const [version, setVersion] = useState<number | undefined>(rates?.version);

    useEffect(() => {
        if (!saved) return;
        const timer = window.setTimeout(() => setSaved(false), 3000);
        return () => window.clearTimeout(timer);
    }, [saved]);

    const dirty = useMemo(
        () =>
            JSON.stringify(rateForm) !== JSON.stringify(baseline.rates) ||
            JSON.stringify(cleanPerType(perTypeForm)) !== JSON.stringify(cleanPerType(baseline.perType)),
        [rateForm, perTypeForm, baseline],
    );

    async function save() {
        setSaving(true);
        setError(null);
        try {
            const result = await updateCostRates({ ...rateForm, perType: cleanPerType(perTypeForm) });
            setVersion(result.costRates.version);
            setBaseline({ rates: rateForm, perType: perTypeForm });
            setSaved(true);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : t("adminV2.costs.policy.saveFailed"));
        } finally {
            setSaving(false);
        }
    }

    function discard() {
        setRateForm(baseline.rates);
        setPerTypeForm(baseline.perType);
        setError(null);
    }

    return (
        <section className="flex flex-col gap-3">
            <div>
                <h2 className="m-0 text-title-sm font-semibold">{t("adminV2.costs.policy.title")}</h2>
                <p className="m-0 mt-1 max-w-4xl text-label text-muted-foreground">{t("adminV2.costs.policy.hint")}</p>
                {version !== undefined ? (
                    <p className="m-0 mt-1 text-caption text-faint">{version === 0 ? t("adminV2.costs.policy.versionDefaults") : t("adminV2.costs.policy.version", { version })}</p>
                ) : null}
            </div>
            {error ? <p className="m-0 text-label text-destructive">{error}</p> : null}

            <div className="overflow-hidden rounded-lg border border-solid border-border-strong bg-card">
                <div className="border-0 border-b border-solid border-border px-4 py-2.5">
                    <div className="text-caption font-semibold uppercase tracking-wide text-faint">{t("adminV2.costs.policy.global")}</div>
                    <div className="text-caption text-muted-foreground">{t("adminV2.costs.policy.globalHint")}</div>
                </div>
                {GLOBAL_FIELDS.map((field) => (
                    <div key={field.id} className="flex items-center justify-between gap-5 border-0 border-b border-solid border-border px-4 py-2.5 last:border-b-0">
                        <Label htmlFor={field.id} className="text-foreground">{t(`adminV2.costs.policy.fields.${field.key}`)}</Label>
                        <Input
                            id={field.id}
                            type="number"
                            step="any"
                            className="h-8 w-40"
                            placeholder={field.placeholder}
                            value={asText(rateForm[field.key])}
                            onChange={(e) => setRateForm((f) => ({ ...f, [field.key]: numberOrUndefined(e.target.value) }))}
                        />
                    </div>
                ))}
            </div>

            <div className="overflow-x-auto rounded-lg border border-solid border-border-strong bg-card">
                <table className="w-full border-collapse text-label">
                    <thead>
                        <tr className="text-left text-caption uppercase tracking-wide text-faint">
                            <th className="px-4 py-2 font-semibold">{t("adminV2.costs.policy.col.type")}</th>
                            <th className="w-28 px-2 py-2 font-semibold">{t("adminV2.costs.policy.col.markup")}</th>
                            <th className="w-28 px-2 py-2 font-semibold">{t("adminV2.costs.policy.col.infra")}</th>
                            <th className="w-28 px-2 py-2 font-semibold">{t("adminV2.costs.policy.col.fixed")}</th>
                            <th className="w-28 px-2 py-2 pr-4 font-semibold">{t("adminV2.costs.policy.col.rate")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {COST_TYPE_GROUPS.map((group) => {
                            const groupKey = group.types[0]?.key.split(".")[0] ?? group.label;
                            return [
                                <tr key={`g-${groupKey}`} className="bg-surface-2">
                                    <td colSpan={5} className="px-4 py-2">
                                        <span className="font-semibold text-foreground">{t(`adminV2.costs.groups.${groupKey}`, { defaultValue: group.label })}</span>
                                        <span className="ml-2 text-caption text-muted-foreground">
                                            {group.rateLabel ? `${t("adminV2.costs.policy.rateIs")} ${group.rateLabel} · ` : ""}
                                            {t(`adminV2.costs.groupNotes.${groupKey}`, { defaultValue: group.note })}
                                        </span>
                                    </td>
                                </tr>,
                                ...group.types.map((typeInfo) => {
                                    const policy = perTypeForm[typeInfo.key] ?? {};
                                    const update = (field: keyof ResourceTypeCostPolicyDto) => (e: ChangeEvent<HTMLInputElement>) =>
                                        setPerTypeForm((f) => ({ ...f, [typeInfo.key]: { ...(f[typeInfo.key] ?? {}), [field]: numberOrUndefined(e.target.value) } }));
                                    const cell = "h-8 px-2";
                                    const label = t(`adminV2.costs.types.${typeInfo.key.replace(".", "_")}`, { defaultValue: typeInfo.label });
                                    return (
                                        <tr key={typeInfo.key} className="border-0 border-t border-solid border-border">
                                            <td className="px-4 py-1.5">
                                                <div className="text-foreground">{label}</div>
                                                <div className="font-mono text-caption text-faint">{typeInfo.key}</div>
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <Input type="number" step="any" className={cell} aria-label={`${label} · ${t("adminV2.costs.policy.col.markup")}`}
                                                    placeholder={rateForm.platformMarkupPct !== undefined ? String(rateForm.platformMarkupPct) : t("adminV2.costs.policy.inherit")}
                                                    value={asText(policy.markupPct)} onChange={update("markupPct")} />
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <Input type="number" step="any" className={cell} aria-label={`${label} · ${t("adminV2.costs.policy.col.infra")}`}
                                                    placeholder={rateForm.infraCostPct !== undefined ? String(rateForm.infraCostPct) : t("adminV2.costs.policy.inherit")}
                                                    value={asText(policy.infraPct)} onChange={update("infraPct")} />
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <Input type="number" step="any" className={cell} aria-label={`${label} · ${t("adminV2.costs.policy.col.fixed")}`}
                                                    placeholder="0.000" value={asText(policy.fixedFeeEur)} onChange={update("fixedFeeEur")} />
                                            </td>
                                            <td className={cn("px-2 py-1.5 pr-4", !group.rateField && "text-center text-faint")}>
                                                {group.rateField ? (
                                                    <Input type="number" step="any" className={cell} aria-label={`${label} · ${group.rateLabel ?? ""}`}
                                                        placeholder={t("adminV2.costs.policy.inherit")}
                                                        value={asText(policy[group.rateField] as number | undefined)} onChange={update(group.rateField)} />
                                                ) : "—"}
                                            </td>
                                        </tr>
                                    );
                                }),
                            ];
                        })}
                    </tbody>
                </table>
            </div>

            <SaveBar dirty={dirty} saving={saving} saved={saved} detail={t("adminV2.costs.policy.title")} onDiscard={discard} onSave={() => void save()} />
        </section>
    );
}
