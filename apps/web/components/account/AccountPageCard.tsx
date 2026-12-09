"use client";

import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * The card every public account page sits in (sign-in, sign-up, verification, password reset),
 * inside the public layout: title, short description, content, optional footer link row.
 */
export function AccountPageCard({ title, description, children, footer }: {
    title: string;
    description?: string;
    children: ReactNode;
    footer?: ReactNode;
}) {
    return (
        <div className="max-w-sm mx-auto">
            <Card>
                <CardHeader className="space-y-1">
                    <CardTitle className="text-xl">{title}</CardTitle>
                    {description && <CardDescription>{description}</CardDescription>}
                </CardHeader>
                <CardContent>{children}</CardContent>
                {footer && (
                    <CardFooter className="justify-center border-t border-border pt-4">
                        <p className="text-sm text-muted-foreground">{footer}</p>
                    </CardFooter>
                )}
            </Card>
        </div>
    );
}

/** A short message in an account form: `info` for what happened, `error` for what went wrong. */
export function AccountNotice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
    const toneClass = tone === "error"
        ? "bg-destructive/10 border-destructive/30 text-destructive"
        : "bg-primary/10 border-primary/30 text-foreground";
    return (
        <div role={tone === "error" ? "alert" : "status"} className={`p-3 rounded-md border text-sm ${toneClass}`}>
            {children}
        </div>
    );
}
