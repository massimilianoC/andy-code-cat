"use client";

import { useEffect, useState } from "react";
import { AdminHeader } from "@/components/admin-v2/AdminHeader";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { getToken } from "@/lib/token-store";
import { getAdminAiAnalytics, getAdminStats, listAdminDeployments, type PlatformStatsDto } from "@/lib/api/admin";
import { getLlmProviders } from "@/lib/api/llm";
import { getEmailQuota, searchEmailLog } from "@/lib/api/adminRecords";
import { emailQuotaWatch } from "@/components/admin-v2/emailQuota";
import { costPeriodFrom, pagedCount, type CostPeriod, type WatchInput } from "@/components/admin-v2/overviewWatch";
import type { AiUsageAnalyticsDto } from "@/lib/api/assets";
import { getAdminCostDashboard, type AdminCostDashboardDto } from "@/lib/api/cost";
import AiUsageSummaryPanel from "@/components/AiUsageSummaryPanel";
import { useAdminV2 } from "@/components/admin-v2/AdminV2Context";
import { AdminOverview } from "@/components/admin-v2/AdminOverview";

// ── Stat card ──────────────────────────────────────────────────────────────────

function StatCard({
    label,
    value,
    sub,
    accentColor,
    href,
}: {
    label: string;
    value: string | number;
    sub?: string;
    accentColor?: string;
    href?: string;
}) {
    const inner = (
        <div
            style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "10px",
                padding: "1rem 1.25rem",
                display: "flex",
                flexDirection: "column",
                gap: "0.35rem",
                borderLeft: accentColor ? `3px solid ${accentColor}` : undefined,
                transition: "border-color 0.15s",
                cursor: href ? "pointer" : undefined,
            }}
        >
            <span
                style={{
                    fontSize: "0.67rem",
                    fontWeight: 600,
                    letterSpacing: "0.09em",
                    textTransform: "uppercase",
                    color: "var(--text-muted)",
                }}
            >
                {label}
            </span>
            <span
                style={{
                    fontSize: "1.75rem",
                    fontWeight: 700,
                    lineHeight: 1.15,
                    color: accentColor ?? "var(--text)",
                    fontVariantNumeric: "tabular-nums",
                }}
            >
                {value}
            </span>
            {sub && (
                <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{sub}</span>
            )}
        </div>
    );

    if (href) {
        return (
            <a href={href} style={{ textDecoration: "none" }}>
                {inner}
            </a>
        );
    }
    return inner;
}

// ── Quick-action link ──────────────────────────────────────────────────────────

function QuickLink({ href, label, description }: { href: string; label: string; description: string }) {
    return (
        <a
            href={href}
            style={{
                display: "flex",
                flexDirection: "column",
                gap: "3px",
                padding: "0.9rem 1.1rem",
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "9px",
                textDecoration: "none",
                transition: "border-color 0.15s, background 0.15s",
            }}
            onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor = "rgba(99,102,241,0.4)";
                (e.currentTarget as HTMLElement).style.background = "rgba(26,29,39,0.9)";
            }}
            onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor = "var(--border)";
                (e.currentTarget as HTMLElement).style.background = "var(--surface)";
            }}
        >
            <span style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text)" }}>{label}</span>
            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{description}</span>
        </a>
    );
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function AdminDashboardPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const [stats, setStats] = useState<PlatformStatsDto | null>(null);
    const [aiAnalytics, setAiAnalytics] = useState<AiUsageAnalyticsDto | null>(null);
    const [costDashboard, setCostDashboard] = useState<AdminCostDashboardDto | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const { beta } = useAdminV2();
    // New interface only: cost period of the overview and the "Da guardare" sources.
    // Owner, 2026-12-04: the overview opens on the last month of costs.
    const [costPeriod, setCostPeriod] = useState<CostPeriod>("30d");
    const [watch, setWatch] = useState<Omit<WatchInput, "blockedUsers" | "failedImages"> | null>(null);

    useEffect(() => {
        const token = getToken();
        if (!beta || !token) return;
        let live = true;
        Promise.allSettled([
            searchEmailLog(token, { status: "failed", limit: 100 }),
            listAdminDeployments(token, { page: 1, limit: 100 }),
            // The provider status the generation itself uses (key configured or not).
            getLlmProviders(token),
            getEmailQuota(token),
        ]).then(([emails, deployments, registry, quota]) => {
            if (!live) return;
            setWatch({
                emailQuota: quota.status === "fulfilled" ? emailQuotaWatch(quota.value) : null,
                failedEmails: emails.status === "fulfilled" ? pagedCount(emails.value.items.length, Boolean(emails.value.nextBefore)) : null,
                blockedSites: deployments.status === "fulfilled"
                    ? pagedCount(deployments.value.deployments.filter((d) => d.isAdminBlocked).length, deployments.value.total > deployments.value.deployments.length)
                    : null,
                providersWithoutKey: registry.status === "fulfilled"
                    ? registry.value.providers.filter((p) => p.isActive && p.requiresKey && !p.hasApiKeyConfigured).map((p) => p.provider)
                    : null,
            });
        });
        return () => { live = false; };
    }, [beta]);

    const changeCostPeriod = (period: CostPeriod) => setCostPeriod(period);

    // The cost dashboard of the chosen period (the classic interface keeps every period). The last
    // answer wins: a slower earlier request never overwrites the period chosen after it.
    useEffect(() => {
        if (!getToken()) return;
        let live = true;
        getAdminCostDashboard(beta ? costPeriodFrom(costPeriod) : undefined)
            .then((dashboard) => { if (live) setCostDashboard(dashboard); })
            .catch(() => { if (live) setCostDashboard(null); });
        return () => { live = false; };
    }, [beta, costPeriod]);

    useEffect(() => {
        const token = getToken();
        if (!token) { router.replace("/login"); return; }
        Promise.allSettled([getAdminStats(token), getAdminAiAnalytics(token)])
            .then((results) => {
                const [statsResult, aiResult] = results;
                if (statsResult.status === "fulfilled") {
                    setStats(statsResult.value);
                } else {
                    setError(statsResult.reason instanceof Error ? statsResult.reason.message : "Failed to load stats");
                }

                if (aiResult.status === "fulfilled") {
                    setAiAnalytics(aiResult.value);
                }

            })
            .finally(() => setLoading(false));
    }, [router]);

    if (loading) {
        return (
            <p style={{ fontSize: "0.875rem", color: "var(--text-muted)" }}>Loading stats…</p>
        );
    }

    if (error) {
        return (
            <div style={{ padding: "0.75rem 1rem", borderRadius: "8px", background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.25)", fontSize: "0.8125rem", color: "var(--danger)" }}>
                {error}
            </div>
        );
    }

    if (!stats) return null;

    // New interface: KPI tiles + AI usage + roles; the cost ledger moves to Costi e tariffe.
    if (beta) {
        return (
            <AdminOverview
                stats={stats}
                aiAnalytics={aiAnalytics}
                costDashboard={costDashboard}
                loading={loading}
                costPeriod={costPeriod}
                onCostPeriod={changeCostPeriod}
                watch={watch ? { ...watch, blockedUsers: stats.blockedUsers, failedImages: aiAnalytics?.totals.failedImages ?? null } : null}
            />
        );
    }

    const tokenK = ((stats.totalTokensConsumedLifetime ?? 0) / 1000).toFixed(1);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "2rem", maxWidth: "1400px" }}>
            {/* ── Header ───────────────────────────────────────────────────── */}
            <AdminHeader
                eyebrow="Manage"
                title="Overview"
                description="Users, projects, published sites, token use and costs across the installation."
            />

            {/* ── Stats grid ───────────────────────────────────────────────── */}
            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
                    gap: "12px",
                }}
            >
                <StatCard
                    label="Total Users"
                    value={stats.totalUsers}
                    href="/admin/users"
                    accentColor="var(--accent)"
                />
                <StatCard
                    label="Blocked Users"
                    value={stats.blockedUsers}
                    accentColor={stats.blockedUsers > 0 ? "var(--danger)" : "var(--border)"}
                    sub={stats.blockedUsers > 0 ? "requires attention" : "all clear"}
                    href="/admin/users"
                />
                <StatCard
                    label="Total Projects"
                    value={stats.totalProjects ?? 0}
                    href="/admin/projects"
                    accentColor="var(--accent)"
                />
                <StatCard
                    label="Live Deployments"
                    value={stats.totalLiveDeployments}
                    accentColor="var(--success)"
                    sub="published sites"
                    href="/admin/projects"
                />
                <StatCard
                    label="Tokens Lifetime"
                    value={`${tokenK}K`}
                    accentColor="#818cf8"
                    sub="all users combined"
                />
            </div>

            <AiUsageSummaryPanel
                title="Superadmin AI monitoring"
                subtitle="Platform-wide spend and recent LLM or image-generation requests."
                analytics={aiAnalytics}
                loading={loading}
            />

            {/* ── Roles breakdown ──────────────────────────────────────────── */}
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <h2 style={{ fontSize: "0.8rem", fontWeight: 600, letterSpacing: "0.09em", textTransform: "uppercase", color: "var(--text-muted)" }}>
                    Roles distribution
                </h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                    {Object.entries(stats.usersByRole).map(([role, count]) => (
                        <div
                            key={role}
                            style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                padding: "6px 12px",
                                borderRadius: "7px",
                                background: "var(--surface)",
                                border: "1px solid var(--border)",
                                fontSize: "0.8125rem",
                            }}
                        >
                            <span
                                style={{
                                    padding: "1px 7px",
                                    borderRadius: "999px",
                                    fontSize: "0.7rem",
                                    fontWeight: 600,
                                    background: role === "superadmin" ? "rgba(99,102,241,0.15)" : "rgba(46,50,72,0.8)",
                                    color: role === "superadmin" ? "var(--accent-hover)" : "var(--text-muted)",
                                    border: role === "superadmin" ? "1px solid rgba(99,102,241,0.3)" : "1px solid transparent",
                                }}
                            >
                                {role}
                            </span>
                            <span style={{ fontWeight: 700, color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>
                                {count as number}
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* ── Cost Ledger ──────────────────────────────────────────────── */}
            {costDashboard && (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: "0.75rem" }}>
                        <h2 style={{ fontSize: "0.8rem", fontWeight: 600, letterSpacing: "0.09em", textTransform: "uppercase", color: "var(--text-muted)" }}>
                            Cost Ledger
                        </h2>
                        <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>single source of truth · all times</span>
                    </div>

                    {/* KPI summary */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: "10px" }}>
                        <StatCard
                            label="Total Cost"
                            value={`€${costDashboard.summary.totalEur.toFixed(2)}`}
                            accentColor="var(--accent)"
                            sub={`${costDashboard.summary.txCount} transactions`}
                        />
                        <StatCard
                            label="Provider Cost"
                            value={`€${costDashboard.summary.providerCostEur.toFixed(2)}`}
                            accentColor="#818cf8"
                        />
                        <StatCard
                            label="Infra Cost"
                            value={`€${costDashboard.summary.infraCostEur.toFixed(2)}`}
                            accentColor="var(--text-muted)"
                        />
                        <StatCard
                            label="Platform Markup"
                            value={`€${costDashboard.summary.platformMarkupEur.toFixed(2)}`}
                            accentColor="var(--success)"
                        />
                    </div>

                    {/* Breakdown by resource type */}
                    {costDashboard.breakdown.length > 0 && (
                        <div style={{
                            background: "var(--surface)",
                            border: "1px solid var(--border)",
                            borderRadius: "10px",
                            overflow: "hidden",
                        }}>
                            <div style={{ padding: "0.75rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
                                <span style={{ fontSize: "0.75rem", fontWeight: 600, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-muted)" }}>
                                    Breakdown by type
                                </span>
                            </div>
                            <div style={{ display: "flex", flexDirection: "column" }}>
                                {costDashboard.breakdown.map((row, i) => (
                                    <div key={row.resourceType} style={{
                                        display: "grid",
                                        gridTemplateColumns: "1fr auto auto auto",
                                        gap: "0.75rem",
                                        padding: "0.6rem 1.25rem",
                                        borderBottom: i < costDashboard.breakdown.length - 1 ? "1px solid var(--border)" : undefined,
                                        alignItems: "center",
                                    }}>
                                        <span style={{ fontSize: "0.8125rem", color: "var(--text)", fontFamily: "monospace" }}>{row.resourceType}</span>
                                        <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", textAlign: "right" }}>{row.txCount} tx</span>
                                        <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", textAlign: "right", minWidth: "60px" }}>
                                            prov €{row.providerCostEur.toFixed(3)}
                                        </span>
                                        <span style={{ fontSize: "0.8125rem", fontWeight: 700, color: "var(--accent-hover)", textAlign: "right", fontVariantNumeric: "tabular-nums", minWidth: "70px" }}>
                                            €{row.totalEur.toFixed(3)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Top projects */}
                    {costDashboard.topProjects.length > 0 && (
                        <div style={{
                            background: "var(--surface)",
                            border: "1px solid var(--border)",
                            borderRadius: "10px",
                            overflow: "hidden",
                        }}>
                            <div style={{ padding: "0.75rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
                                <span style={{ fontSize: "0.75rem", fontWeight: 600, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-muted)" }}>
                                    Top projects by cost
                                </span>
                            </div>
                            <div style={{ display: "flex", flexDirection: "column" }}>
                                {costDashboard.topProjects.slice(0, 5).map((p, i) => (
                                    <div key={p.projectId} style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        padding: "0.6rem 1.25rem",
                                        borderBottom: i < Math.min(costDashboard.topProjects.length, 5) - 1 ? "1px solid var(--border)" : undefined,
                                    }}>
                                        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "300px" }}>
                                            {p.projectId}
                                        </span>
                                        <span style={{ fontSize: "0.8125rem", fontWeight: 700, color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>
                                            €{p.totalEur.toFixed(3)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* ── Quick links ──────────────────────────────────────────────── */}
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <h2 style={{ fontSize: "0.8rem", fontWeight: 600, letterSpacing: "0.09em", textTransform: "uppercase", color: "var(--text-muted)" }}>
                    Quick access
                </h2>
                <div
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                        gap: "10px",
                    }}
                >
                    <QuickLink href="/admin/users" label="Users" description="Accounts, roles, blocks" />
                    <QuickLink href="/admin/projects" label="Projects" description="Every project, published or not — inspect content" />
                    <QuickLink href="/admin/models" label="Models" description="Which models the platform may use" />
                    <QuickLink href="/admin/prompts" label="Prompts" description="Pipeline tasks and system prompts" />
                    <QuickLink href="/admin/config" label="Platform" description="Sites address, background runs, sign-up" />
                </div>
            </div>
        </div>
    );
}
