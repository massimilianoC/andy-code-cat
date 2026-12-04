"use client";

import type { AccessibilityPlatformSettings } from "@andy-code-cat/contracts";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "@/lib/token-store";
import { getAdminConfig, updateAdminConfig, type PlatformConfigDto, type PublishUrlMode, type UserLimitsDto } from "@/lib/api/admin";
import { resolvePublicSiteAddress } from "@/app/workspace/features/header/publishUrl";
import { getAdminCostDashboard, updateCostRates, type CostRatesDto, type ResourceTypeCostPolicyDto } from "@/lib/api/cost";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { NotEnforcedNotice } from "@/components/admin/AdminUi";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { COST_TYPE_GROUPS } from "@/components/admin-v2/costPolicy";
import { useAdminV2 } from "@/components/admin-v2/AdminV2Context";
import { SaveBar } from "@/components/admin-v2/SaveBar";
import Link from "next/link";

/** "a, b\nc" → ["a", "b", "c"]: lowercase DNS labels, empty entries dropped. */
function labelsOf(text: string): string[] {
    return text.split(/[\s,]+/).map((label) => label.trim().toLowerCase()).filter(Boolean);
}

export default function AdminConfigPage() {
    const router = useRouter();
    const [config, setConfig] = useState<PlatformConfigDto | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);

    // Form state — published sites (installation-level, saved on its own)
    const [urlMode, setUrlMode] = useState<PublishUrlMode>("path");
    const [publicDomain, setPublicDomain] = useState("");
    const [publicPort, setPublicPort] = useState("");
    const [shortLinkLabels, setShortLinkLabels] = useState("");
    const [reservedLabels, setReservedLabels] = useState("");
    const [sitesOrigin, setSitesOrigin] = useState("");
    const [savingSites, setSavingSites] = useState(false);
    const [savedSites, setSavedSites] = useState(false);
    const [sitesError, setSitesError] = useState<string | null>(null);

    // Form state — background runs (installation-level, saved on its own)
    const [runLimits, setRunLimits] = useState<{ maxPerUser: string; poolSize: string; maxCostEur: string }>({ maxPerUser: "", poolSize: "", maxCostEur: "" });
    const [runLimitsSource, setRunLimitsSource] = useState<"config" | "environment" | null>(null);
    const [savingRuns, setSavingRuns] = useState(false);
    const [savedRuns, setSavedRuns] = useState(false);
    const [runsError, setRunsError] = useState<string | null>(null);

    function applyRunLimits(c: PlatformConfigDto) {
        if (!c.backgroundRuns) return;
        setRunLimits({
            maxPerUser: String(c.backgroundRuns.maxPerUser),
            poolSize: String(c.backgroundRuns.poolSize),
            maxCostEur: String(c.backgroundRuns.maxCostEur),
        });
        setRunLimitsSource(c.backgroundRuns.source);
    }

    // Form state — accessibility (ACCESSIBILITY_LAYER_SPEC.md), saved on its own
    const [a11y, setA11y] = useState<AccessibilityPlatformSettings>({ layerAvailable: false, companionAvailable: false, contrastTarget: "AA", defaultOnNewProjects: false });
    const [savingA11y, setSavingA11y] = useState(false);
    const [savedA11y, setSavedA11y] = useState(false);
    const [a11yError, setA11yError] = useState<string | null>(null);

    // Form state — access control
    const [registrationOpen, setRegistrationOpen] = useState(true);
    const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
    const [defaultLimits, setDefaultLimits] = useState<Partial<UserLimitsDto>>({});

    // Form state — cost policy
    const [costRatesLoaded, setCostRatesLoaded] = useState(false);
    const [rateForm, setRateForm] = useState<Partial<CostRatesDto>>({});
    const [perTypeForm, setPerTypeForm] = useState<Record<string, Partial<ResourceTypeCostPolicyDto>>>({});
    const [savingRates, setSavingRates] = useState(false);
    const [savedRates, setSavedRates] = useState(false);
    const [ratesError, setRatesError] = useState<string | null>(null);

    // New interface: one save bar for the whole page (it saves only the groups that changed); the
    // cost policy lives in its own section (Costi e tariffe).
    const { beta } = useAdminV2();
    const [savingAll, setSavingAll] = useState(false);
    const [savedAll, setSavedAll] = useState(false);

    function applyConfig(c: PlatformConfigDto) {
        setUrlMode(c.publicSites?.urlMode ?? "path");
        setPublicDomain(c.publicSites?.publicDomain ?? "");
        setPublicPort(c.publicSites?.publicPort ? String(c.publicSites.publicPort) : "");
        setShortLinkLabels((c.publicSites?.shortLinkLabels ?? []).join(", "));
        setReservedLabels((c.publicSites?.reservedLabels ?? []).join(", "));
        setSitesOrigin(c.publicSites?.sitesOrigin ?? "");
        applyRunLimits(c);
        if (c.accessibility) setA11y(c.accessibility);
        setRegistrationOpen(c.registrationOpen);
        setEmailVerificationRequired(c.emailVerificationRequired);
        setDefaultLimits(c.defaultUserLimits ?? {});
    }

    useEffect(() => {
        const token = getToken();
        if (!token) { router.replace("/login"); return; }

        // Load platform config and cost rates in parallel
        Promise.allSettled([
            getAdminConfig(token),
            getAdminCostDashboard(),
        ]).then(([configResult, costResult]) => {
            if (configResult.status === "fulfilled") {
                const c = configResult.value;
                setConfig(c);
                applyConfig(c);
            } else {
                setError(configResult.reason instanceof Error ? configResult.reason.message : "Failed to load config");
            }
            if (costResult.status === "fulfilled" && costResult.value.currentRates) {
                const r = costResult.value.currentRates;
                setRateForm({
                    usdToEurRate:        r.usdToEurRate,
                    platformMarkupPct:   r.platformMarkupPct,
                    infraCostPct:        r.infraCostPct,
                    textEurPer1kTokens:  r.textEurPer1kTokens,
                    imageEurPerAsset:    r.imageEurPerAsset,
                    videoEurPerAsset:    r.videoEurPerAsset,
                });
                setPerTypeForm(r.perType ?? {});
                setCostRatesLoaded(true);
            } else {
                // No rates in DB yet — form stays empty, user sets values from scratch
                setCostRatesLoaded(true);
            }
        }).finally(() => setLoading(false));
    }, [router]);

    async function handleSave(): Promise<boolean> {
        const token = getToken();
        if (!token) return false;
        setSaving(true);
        setSaved(false);
        setError(null);
        try {
            const updated = await updateAdminConfig(token, {
                registrationOpen,
                emailVerificationRequired,
                defaultUserLimits: defaultLimits,
            });
            setConfig(updated);
            setSaved(true);
            setTimeout(() => setSaved(false), 3000);
            return true;
        } catch (e: unknown) {
            // reported by the section's own error text
            setError(e instanceof Error ? e.message : "Failed to save");
            return false;
        } finally {
            setSaving(false);
        }
    }

    async function handleSaveSites(): Promise<boolean> {
        const token = getToken();
        if (!token) return false;
        setSavingSites(true);
        setSavedSites(false);
        setSitesError(null);
        try {
            const updated = await updateAdminConfig(token, {
                publicSites: {
                    urlMode,
                    publicDomain: publicDomain.trim().toLowerCase(),
                    ...(publicPort.trim() ? { publicPort: Number(publicPort.trim()) } : {}),
                    ...(labelsOf(shortLinkLabels).length ? { shortLinkLabels: labelsOf(shortLinkLabels) } : {}),
                    ...(labelsOf(reservedLabels).length ? { reservedLabels: labelsOf(reservedLabels) } : {}),
                    sitesOrigin: sitesOrigin.trim(),
                },
            });
            setConfig(updated);
            setUrlMode(updated.publicSites.urlMode);
            setPublicDomain(updated.publicSites.publicDomain);
            setPublicPort(updated.publicSites.publicPort ? String(updated.publicSites.publicPort) : "");
            setShortLinkLabels((updated.publicSites.shortLinkLabels ?? []).join(", "));
            setReservedLabels((updated.publicSites.reservedLabels ?? []).join(", "));
            setSitesOrigin(updated.publicSites.sitesOrigin);
            setSavedSites(true);
            setTimeout(() => setSavedSites(false), 3000);
            return true;
        } catch (e: unknown) {
            // reported by the section's own error text
            setSitesError(e instanceof Error ? e.message : "Failed to save");
            return false;
        } finally {
            setSavingSites(false);
        }
    }

    async function handleSaveAccessibility(): Promise<boolean> {
        const token = getToken();
        if (!token) return false;
        setSavingA11y(true);
        setSavedA11y(false);
        setA11yError(null);
        try {
            const updated = await updateAdminConfig(token, { accessibility: a11y });
            setConfig(updated);
            if (updated.accessibility) setA11y(updated.accessibility);
            setSavedA11y(true);
            setTimeout(() => setSavedA11y(false), 3000);
            return true;
        } catch (e: unknown) {
            // reported by the section's own error text
            setA11yError(e instanceof Error ? e.message : "Failed to save");
            return false;
        } finally {
            setSavingA11y(false);
        }
    }

    async function handleSaveRunLimits(): Promise<boolean> {
        const token = getToken();
        if (!token) return false;
        setSavingRuns(true);
        setSavedRuns(false);
        setRunsError(null);
        try {
            const updated = await updateAdminConfig(token, {
                backgroundRuns: {
                    maxPerUser: Number(runLimits.maxPerUser),
                    poolSize: Number(runLimits.poolSize),
                    maxCostEur: Number(runLimits.maxCostEur),
                },
            });
            setConfig(updated);
            applyRunLimits(updated);
            setSavedRuns(true);
            setTimeout(() => setSavedRuns(false), 3000);
            return true;
        } catch (e: unknown) {
            // reported by the section's own error text
            setRunsError(e instanceof Error ? e.message : "Failed to save");
            return false;
        } finally {
            setSavingRuns(false);
        }
    }

    async function handleSaveRates() {
        setSavingRates(true);
        setSavedRates(false);
        setRatesError(null);
        try {
            // Strip undefined-valued keys from each per-type policy before sending
            const cleanPerType: Record<string, Partial<ResourceTypeCostPolicyDto>> = {};
            for (const [typeKey, policy] of Object.entries(perTypeForm)) {
                const clean: Partial<ResourceTypeCostPolicyDto> = {};
                for (const [k, v] of Object.entries(policy)) {
                    if (v !== undefined) (clean as Record<string, unknown>)[k] = v;
                }
                if (Object.keys(clean).length > 0) cleanPerType[typeKey] = clean;
            }
            await updateCostRates({ ...rateForm, perType: cleanPerType });
            setSavedRates(true);
            setTimeout(() => setSavedRates(false), 3000);
        } catch (e: unknown) {
            setRatesError(e instanceof Error ? e.message : "Failed to save cost policy");
        } finally {
            setSavingRates(false);
        }
    }

    // Unsaved groups, compared with the configuration last loaded or saved (new interface only).
    const sitesDirty = Boolean(config) && (
        urlMode !== (config?.publicSites?.urlMode ?? "path")
        || publicDomain !== (config?.publicSites?.publicDomain ?? "")
        || publicPort !== (config?.publicSites?.publicPort ? String(config.publicSites.publicPort) : "")
        || shortLinkLabels !== (config?.publicSites?.shortLinkLabels ?? []).join(", ")
        || reservedLabels !== (config?.publicSites?.reservedLabels ?? []).join(", ")
        || sitesOrigin !== (config?.publicSites?.sitesOrigin ?? "")
    );
    const runsDirty = Boolean(config?.backgroundRuns) && (
        runLimits.maxPerUser !== String(config?.backgroundRuns?.maxPerUser)
        || runLimits.poolSize !== String(config?.backgroundRuns?.poolSize)
        || runLimits.maxCostEur !== String(config?.backgroundRuns?.maxCostEur)
    );
    const accessDirty = Boolean(config) && (
        registrationOpen !== config?.registrationOpen || emailVerificationRequired !== config?.emailVerificationRequired
    );
    const a11yDirty = Boolean(config?.accessibility) && JSON.stringify(a11y) !== JSON.stringify(config?.accessibility);
    const dirtyGroups = [
        sitesDirty && "Published sites",
        runsDirty && "Background runs",
        accessDirty && "Access Control",
        a11yDirty && "Accessibility",
    ].filter((group): group is string => Boolean(group));

    async function handleSaveAll() {
        setSavingAll(true);
        setSavedAll(false);
        try {
            let ok = true;
            if (sitesDirty) ok = (await handleSaveSites()) && ok;
            if (runsDirty) ok = (await handleSaveRunLimits()) && ok;
            if (accessDirty) ok = (await handleSave()) && ok;
            if (a11yDirty) ok = (await handleSaveAccessibility()) && ok;
            // "Saved" only when every section saved; a failed one keeps its own error text.
            if (ok) {
                setSavedAll(true);
                setTimeout(() => setSavedAll(false), 3000);
            }
        } finally {
            setSavingAll(false);
        }
    }

    function handleDiscardAll() {
        if (!config) return;
        applyConfig(config);
        setSitesError(null);
        setRunsError(null);
        setA11yError(null);
        setError(null);
    }

    if (loading) return <p className="text-muted-foreground text-sm">Loading…</p>;

    function ToggleField({
        label,
        description,
        checked,
        onToggle,
    }: {
        label: string;
        description: string;
        checked: boolean;
        onToggle: () => void;
    }) {
        return (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card/60 px-4 py-3">
                <div className="space-y-1">
                    <Label className="text-sm font-medium">{label}</Label>
                    <p className="text-xs text-muted-foreground">{description}</p>
                </div>
                <Button
                    type="button"
                    variant={checked ? "default" : "outline"}
                    size="sm"
                    className="min-w-24"
                    onClick={onToggle}
                    aria-pressed={checked}
                >
                    {checked ? "Enabled" : "Disabled"}
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <AdminHeader
                eyebrow="Advanced"
                title="Platform"
                description="Installation-wide settings: where published sites live, background-run limits, sign-up and verification, cost policy."
            />

            {error && <p className="text-destructive text-sm">{error}</p>}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                {/* Published sites — how a published site is addressed */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Published sites</CardTitle>
                        <CardDescription className="text-xs">
                            How the address of a published site is built. Applies to every site at once, existing ones
                            included: nothing is stored per site, so changing it (or moving to another server or domain)
                            re-addresses all of them. Both <span className="font-mono">/p/&#123;id&#125;/</span> and{" "}
                            <span className="font-mono">/&#123;slug&#125;/</span> always keep working.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-2">
                            <Label>Address mode</Label>
                            <div className="flex flex-col gap-2 text-sm">
                                <label className="flex items-start gap-2 cursor-pointer">
                                    <input type="radio" name="urlMode" className="mt-1" checked={urlMode === "path"} onChange={() => setUrlMode("path")} />
                                    <span>
                                        <span className="font-medium">Path</span> — <span className="font-mono text-xs">{sitesOrigin.trim() ? `${sitesOrigin.trim().replace(/\/+$/, "")}/my-site/` : resolvePublicSiteAddress("/my-site/")}</span>
                                        <span className="block text-xs text-muted-foreground">One host for all sites. Needs one DNS name and certificate — never the app&apos;s own.</span>
                                    </span>
                                </label>
                                <label className="flex items-start gap-2 cursor-pointer">
                                    <input type="radio" name="urlMode" className="mt-1" checked={urlMode === "subdomain"} onChange={() => setUrlMode("subdomain")} />
                                    <span>
                                        <span className="font-medium">Subdomain</span> — <span className="font-mono text-xs">https://my-site.{publicDomain.trim() || "example.com"}{publicPort.trim() && publicPort.trim() !== "443" ? `:${publicPort.trim()}` : ""}</span>
                                        <span className="block text-xs text-muted-foreground">Needs wildcard DNS and a wildcard certificate for *.domain pointing at this server.</span>
                                    </span>
                                </label>
                            </div>
                        </div>
                        <div className="space-y-1">
                            <Label>Sites origin {urlMode === "path" ? "" : "(beta address next to the subdomain one)"}</Label>
                            <Input
                                value={sitesOrigin}
                                onChange={(e) => setSitesOrigin(e.target.value)}
                                placeholder="https://sites.example.com"
                            />
                            <p className="text-xs text-muted-foreground">
                                Must be a different host from the app: published sites run user code, and on the app&apos;s
                                origin that code could read the session of whoever opens it. Site links that arrive on the
                                app&apos;s host are redirected here. Empty: sites are addressed on the API origin, which is only
                                safe when the API has its own host.
                            </p>
                        </div>
                        <div className="space-y-1">
                            <Label>Public domain {urlMode === "subdomain" ? "(required)" : "(subdomain mode only)"}</Label>
                            <Input
                                value={publicDomain}
                                onChange={(e) => setPublicDomain(e.target.value)}
                                placeholder="example.com"
                                disabled={urlMode !== "subdomain"}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label>Port of site addresses (subdomain mode, empty = 443)</Label>
                            <Input
                                value={publicPort}
                                onChange={(e) => setPublicPort(e.target.value.replace(/[^0-9]/g, ""))}
                                placeholder="8443"
                                inputMode="numeric"
                                disabled={urlMode !== "subdomain"}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label>Short-link labels (subdomain mode, comma-separated)</Label>
                            <Input
                                value={shortLinkLabels}
                                onChange={(e) => setShortLinkLabels(e.target.value)}
                                placeholder="my-site, ab12cd34"
                                disabled={urlMode !== "subdomain"}
                            />
                            <p className="text-xs text-muted-foreground">
                                Sites whose name is kept on the hosting side as a link on the standard port, which
                                redirects to the site: their address has no port.
                            </p>
                        </div>
                        <div className="space-y-1">
                            <Label>Names reserved by the hosting side (subdomain mode, comma-separated)</Label>
                            <Input
                                value={reservedLabels}
                                onChange={(e) => setReservedLabels(e.target.value)}
                                placeholder="www, mail, app"
                                disabled={urlMode !== "subdomain"}
                            />
                            <p className="text-xs text-muted-foreground">
                                Names the DNS uses for something else. A site with one of these slugs is addressed by its id.
                            </p>
                        </div>
                        {sitesError && <p className="text-destructive text-xs">{sitesError}</p>}
                        {!beta && (
                        <div className="flex items-center gap-3">
                            <Button size="sm" onClick={handleSaveSites} disabled={savingSites}>
                                {savingSites ? "Saving…" : "Save published sites"}
                            </Button>
                            {savedSites && <span className="text-xs text-emerald-500">Saved</span>}
                        </div>
                        )}
                    </CardContent>
                </Card>

                {/* Background runs — Vibe auto-mode limits (docs/specs/BACKGROUND_RUNS.md §6.3) */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Background runs</CardTitle>
                        <CardDescription className="text-xs">
                            Limits of the Vibe auto-mode, read at every use: a change applies to the next run
                            without a restart. {runLimitsSource === "environment"
                                ? "Not saved yet — the deployment defaults (BACKGROUND_RUN_*) apply."
                                : "Saved here; the BACKGROUND_RUN_* environment values no longer apply."}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div className="space-y-1">
                                <Label htmlFor="bgrun-per-user">Runs per user</Label>
                                <Input id="bgrun-per-user" type="number" min={1} max={20} step={1}
                                    value={runLimits.maxPerUser}
                                    onChange={(e) => setRunLimits((prev) => ({ ...prev, maxPerUser: e.target.value }))} />
                                <p className="text-xs text-muted-foreground">In flight at once; at the limit Auto waits.</p>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="bgrun-pool">Parallel runs (all users)</Label>
                                <Input id="bgrun-pool" type="number" min={1} max={16} step={1}
                                    value={runLimits.poolSize}
                                    onChange={(e) => setRunLimits((prev) => ({ ...prev, poolSize: e.target.value }))} />
                                <p className="text-xs text-muted-foreground">Executed by the worker together; the rest queue.</p>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="bgrun-cost">Cost ceiling per run (€)</Label>
                                <Input id="bgrun-cost" type="number" min={0.01} max={50} step={0.05}
                                    value={runLimits.maxCostEur}
                                    onChange={(e) => setRunLimits((prev) => ({ ...prev, maxCostEur: e.target.value }))} />
                                <p className="text-xs text-muted-foreground">A run above it is stopped after its current step.</p>
                            </div>
                        </div>
                        {runsError && <p className="text-destructive text-xs">{runsError}</p>}
                        {!beta && (
                        <div className="flex items-center gap-3">
                            <Button size="sm" onClick={handleSaveRunLimits} disabled={savingRuns}>
                                {savingRuns ? "Saving…" : "Save background runs"}
                            </Button>
                            {savedRuns && <span className="text-xs text-success">Saved</span>}
                        </div>
                        )}
                    </CardContent>
                </Card>

                {/* Access Control */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Access Control</CardTitle>
                        <CardDescription className="text-xs">
                            Control who can sign up and how accounts are verified.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <ToggleField
                            label="Registration open"
                            description="When off, the /register endpoint returns 403 for regular signups. The superadmin can still create users via the admin panel."
                            checked={registrationOpen}
                            onToggle={() => setRegistrationOpen((v) => !v)}
                        />

                        <ToggleField
                            label="Email verification required"
                            description="When on, unverified users are blocked from accessing the platform."
                            checked={emailVerificationRequired}
                            onToggle={() => setEmailVerificationRequired((v) => !v)}
                        />
                    </CardContent>
                </Card>

                {/* Accessibility (ACCESSIBILITY_LAYER_SPEC.md) */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Accessibility</CardTitle>
                        <CardDescription className="text-xs">
                            Optional features. Available here = each project owner can turn them on in the project hub (INFO). Off by default.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <ToggleField
                            label="Accessibility layer (WCAG 2.1 AA rules in the prompt)"
                            description="Adds Layer W to generations of projects that turn it on: contrast pairs, landmarks, labels and ARIA, keyboard and focus, reduced motion. Applies from the next generation; it is guidance to the model, not a conformance certificate."
                            checked={a11y.layerAvailable}
                            onToggle={() => setA11y((v) => ({ ...v, layerAvailable: !v.layerAvailable }))}
                        />
                        <div className="flex items-center justify-between gap-4">
                            <div>
                                <Label htmlFor="a11y-contrast" className="text-sm">Contrast target</Label>
                                <p className="text-xs text-muted-foreground">AA: 4.5:1 text, 3:1 large text. AAA: 7:1 and 4.5:1.</p>
                            </div>
                            <select
                                id="a11y-contrast"
                                className="h-9 rounded-md border bg-background px-2 text-sm"
                                value={a11y.contrastTarget}
                                onChange={(e) => setA11y((v) => ({ ...v, contrastTarget: e.target.value === "AAA" ? "AAA" : "AA" }))}
                            >
                                <option value="AA">AA</option>
                                <option value="AAA">AAA contrast</option>
                            </select>
                        </div>
                        <ToggleField
                            label="Visitor accessibility companion"
                            description="Andy's own accessibility panel (the a11y module of the platform runtime, about 12 KB, no third-party code, no network) added to published sites and ZIPs of sites, landing pages and forms whose owner turns it on: text size, dark or light contrast, text spacing, readable font, stop animations, highlight links. Not for games, slides or posters."
                            checked={a11y.companionAvailable}
                            onToggle={() => setA11y((v) => ({ ...v, companionAvailable: !v.companionAvailable }))}
                        />
                        <ToggleField
                            label="On by default for new projects (Vibe and Auto included)"
                            description="Projects created from now on start with the layer and the visitor panel turned on, for sites, landing pages and forms only (a game created by Vibe gets neither). Existing projects do not change; owners can still turn them off in the project hub."
                            checked={a11y.defaultOnNewProjects}
                            onToggle={() => setA11y((v) => ({ ...v, defaultOnNewProjects: !v.defaultOnNewProjects }))}
                        />
                        {!beta ? (
                        <div className="flex items-center gap-3">
                            <Button size="sm" onClick={handleSaveAccessibility} disabled={savingA11y}>
                                {savingA11y ? "Saving…" : "Save accessibility"}
                            </Button>
                            {savedA11y && <span className="text-xs text-muted-foreground">Saved</span>}
                            {a11yError && <span className="text-xs text-destructive">{a11yError}</span>}
                        </div>
                        ) : a11yError ? <p className="text-xs text-destructive">{a11yError}</p> : null}
                    </CardContent>
                </Card>

                {/* Default User Limits */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Default user limits</CardTitle>
                        <CardDescription className="text-xs">
                            Intended defaults for new accounts. Use -1 for unlimited.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <NotEnforcedNotice>
                            Not copied to new accounts and not checked anywhere yet, so they have no effect.
                            Read-only until enforced (see the TODO list in SUPER_ADMIN_SPEC.md).
                        </NotEnforcedNotice>
                        <fieldset disabled className="m-0 grid grid-cols-2 gap-3 border-0 p-0 opacity-60">
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="dl-plan" className="text-xs">Plan name</Label>
                                <Input
                                    id="dl-plan"
                                    value={defaultLimits.plan ?? ""}
                                    onChange={(e) => setDefaultLimits((f) => ({ ...f, plan: e.target.value }))}
                                    placeholder="unlimited"
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="dl-projects" className="text-xs">Max projects (-1 = ∞)</Label>
                                <Input
                                    id="dl-projects"
                                    type="number"
                                    value={defaultLimits.maxProjects ?? ""}
                                    onChange={(e) => setDefaultLimits((f) => ({ ...f, maxProjects: Number(e.target.value) }))}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="dl-tokens" className="text-xs">Max tokens/month (K)</Label>
                                <Input
                                    id="dl-tokens"
                                    type="number"
                                    value={defaultLimits.maxMonthlyTokensK ?? ""}
                                    onChange={(e) => setDefaultLimits((f) => ({ ...f, maxMonthlyTokensK: Number(e.target.value) }))}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="dl-storage" className="text-xs">Max storage (MB)</Label>
                                <Input
                                    id="dl-storage"
                                    type="number"
                                    value={defaultLimits.maxStorageMb ?? ""}
                                    onChange={(e) => setDefaultLimits((f) => ({ ...f, maxStorageMb: Number(e.target.value) }))}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="dl-sites" className="text-xs">Max published sites</Label>
                                <Input
                                    id="dl-sites"
                                    type="number"
                                    value={defaultLimits.maxPublishedSites ?? ""}
                                    onChange={(e) => setDefaultLimits((f) => ({ ...f, maxPublishedSites: Number(e.target.value) }))}
                                />
                            </div>
                        </fieldset>
                    </CardContent>
                </Card>
            </div>

            {/* Last updated */}
            {config && (
                <p className="text-xs text-muted-foreground">
                    Last updated: {new Date(config.updatedAt).toLocaleString()}
                </p>
            )}

            {beta ? (
                <>
                    <p className="text-xs text-muted-foreground">
                        Cost policy (markup, infra share, fees per type): <Link href="/admin/costs" className="text-primary">Costi e tariffe →</Link>
                    </p>
                    <SaveBar
                        dirty={dirtyGroups.length > 0}
                        saving={savingAll}
                        saved={savedAll}
                        detail={dirtyGroups.join(", ")}
                        onDiscard={handleDiscardAll}
                        onSave={() => void handleSaveAll()}
                    />
                </>
            ) : (
            <>
            <div className="flex items-center gap-3">
                <Button onClick={handleSave} disabled={saving}>
                    {saving ? "Saving…" : "Save Configuration"}
                </Button>
                {saved && <span className="text-sm text-green-400">Saved!</span>}
            </div>

            {/* ── Cost Policy ─────────────────────────────────────────────── */}
            <div className="pt-6 space-y-4">
                <div>
                    <h2 className="text-xl font-semibold">Cost Policy</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Configure markup, infra share, and fixed fees per transaction type.
                        Leave a field blank to inherit the global default.
                        Where the provider reports actual cost (e.g. OpenRouter), that value is used
                        directly as the base; for others (e.g. SiliconFlow) cost is estimated from
                        token counts using the configured rate.
                    </p>
                </div>

                {ratesError && <p className="text-destructive text-sm">{ratesError}</p>}

                {/* ── Global defaults ──────────────────────────────────────── */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Global Defaults</CardTitle>
                        <CardDescription className="text-xs">
                            Applied to all transaction types unless a per-type override is set below.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                            {([
                                { id: "g-usd",    label: "USD → EUR rate",     key: "usdToEurRate",       placeholder: "0.92" },
                                { id: "g-markup", label: "Platform markup",     key: "platformMarkupPct",  placeholder: "0.10 = 10%" },
                                { id: "g-infra",  label: "Infra share",         key: "infraCostPct",       placeholder: "0.05 = 5%" },
                                { id: "g-token",  label: "€ / 1k tokens (LLM)",key: "textEurPer1kTokens", placeholder: "0.005" },
                                { id: "g-img",    label: "€ / image asset",     key: "imageEurPerAsset",   placeholder: "0.10" },
                                { id: "g-vid",    label: "€ / video asset",     key: "videoEurPerAsset",   placeholder: "0.20" },
                            ] as const).map(({ id, label, key, placeholder }) => (
                                <div key={id} className="flex flex-col gap-1">
                                    <Label htmlFor={id} className="text-xs">{label}</Label>
                                    <Input
                                        id={id}
                                        type="number"
                                        step="any"
                                        placeholder={placeholder}
                                        value={rateForm[key] !== undefined ? String(rateForm[key]) : ""}
                                        onChange={(e) => setRateForm((f) => ({
                                            ...f,
                                            [key]: e.target.value === "" ? undefined : Number(e.target.value),
                                        }))}
                                    />
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>

                {/* ── Per-type overrides ───────────────────────────────────── */}
                {COST_TYPE_GROUPS.map((group) => (
                    <Card key={group.label}>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base">{group.label}</CardTitle>
                            <CardDescription className="text-xs">{group.note}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {/* Column header row */}
                            <div className={`grid gap-2 mb-2 px-1 text-xs font-medium text-muted-foreground ${group.rateField ? "grid-cols-[minmax(140px,1fr)_80px_80px_80px_80px]" : "grid-cols-[minmax(140px,1fr)_80px_80px_80px]"}`}>
                                <span>Type</span>
                                <span>Markup&nbsp;%</span>
                                <span>Infra&nbsp;%</span>
                                <span>Fixed&nbsp;€</span>
                                {group.rateField && <span>{group.rateLabel}</span>}
                            </div>
                            <div className="space-y-1.5">
                                {group.types.map((typeInfo) => {
                                    const policy = perTypeForm[typeInfo.key] ?? {};
                                    const upd = (patch: Partial<ResourceTypeCostPolicyDto>) =>
                                        setPerTypeForm((f) => ({ ...f, [typeInfo.key]: { ...(f[typeInfo.key] ?? {}), ...patch } }));
                                    const numVal = (v: number | undefined) => v !== undefined ? String(v) : "";
                                    const onNum = (field: keyof ResourceTypeCostPolicyDto) =>
                                        (e: React.ChangeEvent<HTMLInputElement>) =>
                                            upd({ [field]: e.target.value === "" ? undefined : Number(e.target.value) });
                                    return (
                                        <div
                                            key={typeInfo.key}
                                            className={`grid gap-2 items-center ${group.rateField ? "grid-cols-[minmax(140px,1fr)_80px_80px_80px_80px]" : "grid-cols-[minmax(140px,1fr)_80px_80px_80px]"}`}
                                        >
                                            <div>
                                                <p className="text-xs font-medium leading-tight">{typeInfo.label}</p>
                                                <p className="text-[10px] font-mono text-muted-foreground">{typeInfo.key}</p>
                                            </div>
                                            <Input type="number" step="any" className="h-7 text-xs px-2"
                                                placeholder={rateForm.platformMarkupPct !== undefined ? String(rateForm.platformMarkupPct) : "global"}
                                                value={numVal(policy.markupPct)} onChange={onNum("markupPct")} />
                                            <Input type="number" step="any" className="h-7 text-xs px-2"
                                                placeholder={rateForm.infraCostPct !== undefined ? String(rateForm.infraCostPct) : "global"}
                                                value={numVal(policy.infraPct)} onChange={onNum("infraPct")} />
                                            <Input type="number" step="any" className="h-7 text-xs px-2"
                                                placeholder="0.000"
                                                value={numVal(policy.fixedFeeEur)} onChange={onNum("fixedFeeEur")} />
                                            {group.rateField && (
                                                <Input type="number" step="any" className="h-7 text-xs px-2"
                                                    placeholder="global"
                                                    value={numVal(policy[group.rateField])} onChange={onNum(group.rateField)} />
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </CardContent>
                    </Card>
                ))}

                <div className="flex items-center gap-3">
                    <Button onClick={handleSaveRates} disabled={savingRates} variant="outline">
                        {savingRates ? "Saving rates…" : "Save Cost Policy"}
                    </Button>
                    {savedRates && <span className="text-sm text-green-400">Saved!</span>}
                </div>
            </div>
            </>
            )}
        </div>
    );
}
