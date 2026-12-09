"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * An address shown in full (it wraps, never truncated) with a copy button beside it — for the
 * links a person hands on: a kiosk's third-level address, its address on the app, a site's address.
 */
export function CopyableAddress({ value, copyLabel }: { value: string; copyLabel: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <span className="flex min-w-0 max-w-full items-center gap-2">
            <code className="min-w-0 break-all text-label text-muted-strong">{value}</code>
            <Button type="button" variant="outline" size="xs" className="shrink-0 gap-1" aria-label={`${copyLabel}: ${value}`} onClick={() => {
                void navigator.clipboard?.writeText(value).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }).catch(() => undefined);
            }}>
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copyLabel}
            </Button>
        </span>
    );
}
