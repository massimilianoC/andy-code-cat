"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Accessibility } from "lucide-react";
import type { ProjectAccessibilityDto } from "@andy-code-cat/contracts";
import { getProjectAccessibility, setProjectAccessibility } from "@/lib/api/projects";
import { HubCard } from "./HubCard";

interface AccessibilitySettingsProps {
    projectId: string;
    token: string;
    active: boolean;
}

type Feature = "layer" | "companion";

/**
 * Project switches of the optional accessibility features (ACCESSIBILITY_LAYER_SPEC.md §3). Shown
 * only when the superadmin made at least one feature available; the companion switch only for
 * formats that support it (sites, landing pages, forms).
 */
export function AccessibilitySettings({ projectId, token, active }: AccessibilitySettingsProps) {
    const { t } = useTranslation();
    const [state, setState] = useState<ProjectAccessibilityDto | null>(null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        getProjectAccessibility(token, projectId)
            .then(({ accessibility }) => { if (live) setState(accessibility); })
            .catch(() => { if (live) setState(null); });
        return () => { live = false; };
    }, [active, token, projectId]);

    if (!state || (!state.available.layer && !state.available.companion)) return null;

    const toggle = async (feature: Feature, value: boolean) => {
        const previous = state;
        setState({ ...state, project: { ...state.project, [feature]: value } });
        setSaving(true);
        setMessage(null);
        try {
            const { accessibility } = await setProjectAccessibility(token, projectId, { [feature]: value });
            setState(accessibility);
            setMessage(t("hub.saved"));
        } catch {
            setState(previous);
            setMessage(t("hub.saveError"));
        } finally {
            setSaving(false);
        }
    };

    const features: Feature[] = [
        ...(state.available.layer ? ["layer" as const] : []),
        ...(state.available.companion && state.companionSupported ? ["companion" as const] : []),
    ];

    return (
        <HubCard className="mt-5"><section className="space-y-2" aria-labelledby="hub-a11y-title">
            <h3 id="hub-a11y-title" className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Accessibility className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                {t("hub.a11y.title")}
            </h3>
            {features.map((feature) => {
                const id = `hub-a11y-${feature}`;
                return (
                    <div key={feature} className="space-y-0.5">
                        <label htmlFor={id} className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer">
                            <input
                                id={id}
                                type="checkbox"
                                className="w-4 h-4 accent-primary cursor-pointer"
                                checked={state.project[feature]}
                                disabled={saving}
                                aria-describedby={`${id}-hint`}
                                onChange={(event) => void toggle(feature, event.target.checked)}
                            />
                            {t(`hub.a11y.${feature}`, feature === "layer" ? { target: state.contrastTarget } : undefined)}
                        </label>
                        <p id={`${id}-hint`} className="text-xs text-muted-foreground pl-6">{t(`hub.a11y.${feature}Hint`)}</p>
                    </div>
                );
            })}
            {state.byDefault ? (
                <p className="text-xs text-muted-foreground">{t("hub.a11y.byDefault")}</p>
            ) : null}
            {state.available.companion && !state.companionSupported ? (
                <p className="text-xs text-muted-foreground">{t("hub.a11y.companionUnsupported")}</p>
            ) : null}
            <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
        </section></HubCard>
    );
}
