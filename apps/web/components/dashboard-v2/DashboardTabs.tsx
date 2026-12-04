"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface DashboardTab<T extends string> {
    id: T;
    label: string;
    icon: ReactNode;
    count?: number;
}

/** Tabs of the dashboard content (Progetti · Template · Consumi · Guida). */
export function DashboardTabs<T extends string>({ tabs, value, onChange }: { tabs: Array<DashboardTab<T>>; value: T; onChange: (id: T) => void }) {
    return (
        <div role="tablist" className="mb-6 flex items-center gap-1 border-0 border-b border-solid border-border">
            {tabs.map((tab) => (
                <Button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={value === tab.id}
                    variant="ghost"
                    className={cn(
                        "-mb-px h-10 gap-2 rounded-none border-0 border-b-2 border-solid bg-transparent px-3 text-body hover:bg-transparent",
                        value === tab.id ? "border-primary text-foreground" : "border-transparent text-muted-strong hover:text-foreground",
                    )}
                    onClick={() => onChange(tab.id)}
                >
                    {tab.icon}
                    {tab.label}
                    {tab.count != null ? <span className="rounded-full bg-surface-2 px-2 text-caption text-muted-strong">{tab.count}</span> : null}
                </Button>
            ))}
        </div>
    );
}
