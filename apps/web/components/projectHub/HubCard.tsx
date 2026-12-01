import { FlashValue } from "@/components/ui/live-refresh";
import React from "react";
import { cn } from "@/lib/utils";

interface HubCardProps {
    title?: React.ReactNode;
    description?: React.ReactNode;
    icon?: React.ReactNode;
    actions?: React.ReactNode;
    className?: string;
    children: React.ReactNode;
    id?: string;
}

/** A section of the Project Hub: elevated surface, clear title, optional description and actions. */
export function HubCard({ title, description, icon, actions, className, children, id }: HubCardProps) {
    const headingId = id ? `${id}-title` : undefined;
    return (
        <section aria-labelledby={headingId} className={cn("rounded-xl border border-border bg-card/80 p-4 shadow-sm space-y-3", className)}>
            {title ? (
                <header className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                        <h3 id={headingId} className="text-sm font-semibold text-foreground flex items-center gap-2">
                            {icon ? <span className="text-primary shrink-0" aria-hidden="true">{icon}</span> : null}
                            {title}
                        </h3>
                        {description ? <p className="text-xs text-muted-foreground leading-relaxed">{description}</p> : null}
                    </div>
                    {actions ? <div className="shrink-0 flex items-center gap-2">{actions}</div> : null}
                </header>
            ) : null}
            {children}
        </section>
    );
}

/** A key figure: small label, big value, optional hint underneath. */
export function HubStat({ label, value, hint, tone = "default" }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "default" | "good" | "muted" }) {
    return (
        <div className="rounded-xl border border-border bg-card/80 px-4 py-3 shadow-sm min-w-0">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
            <dd className={cn("mt-1 text-lg font-semibold tabular-nums truncate", tone === "good" ? "text-emerald-400" : tone === "muted" ? "text-muted-foreground" : "text-foreground")}>{typeof value === "string" || typeof value === "number" ? <FlashValue value={value}>{value}</FlashValue> : value}</dd>
            {hint ? <dd className="mt-0.5 text-xs text-muted-foreground truncate">{hint}</dd> : null}
        </div>
    );
}
