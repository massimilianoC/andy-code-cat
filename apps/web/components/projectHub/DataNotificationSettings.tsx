"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bell } from "lucide-react";
import type { ProjectNotificationSettingsDto } from "@andy-code-cat/contracts";
import { getProjectNotificationSettings, updateProjectNotificationSettings } from "@/lib/api/forms";

interface DataNotificationSettingsProps {
    projectId: string;
    token: string;
    active: boolean;
    /** One line for a toolbar (DATI → Moduli) instead of the INFO section. */
    compact?: boolean;
}

type Channel = keyof ProjectNotificationSettingsDto["formSubmissions"];

/** Switches for "tell me about new form submissions" — in the app and by e-mail (PROJECT_HUB_SPEC.md §5). */
export function DataNotificationSettings({ projectId, token, active, compact = false }: DataNotificationSettingsProps) {
    const { t } = useTranslation();
    const [settings, setSettings] = useState<ProjectNotificationSettingsDto | null>(null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!active || !token) return;
        let live = true;
        getProjectNotificationSettings(token, projectId)
            .then(({ settings: loaded }) => { if (live) setSettings(loaded); })
            .catch(() => { if (live) setMessage(t("hub.loadError")); });
        return () => { live = false; };
    }, [active, token, projectId, t]);

    const toggle = async (channel: Channel, value: boolean) => {
        if (!settings) return;
        const next = { ...settings, formSubmissions: { ...settings.formSubmissions, [channel]: value } };
        setSettings(next);
        setSaving(true);
        setMessage(null);
        try {
            const { settings: saved } = await updateProjectNotificationSettings(token, projectId, next);
            setSettings(saved);
            setMessage(t("hub.saved"));
        } catch {
            setSettings(settings);
            setMessage(t("hub.saveError"));
        } finally {
            setSaving(false);
        }
    };

    const switches = (["inApp", "email"] as const).map((channel) => {
        const id = `hub-notify-${compact ? "c" : "i"}-${channel}`;
        return (
            <label key={channel} htmlFor={id} className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer">
                <input
                    id={id}
                    type="checkbox"
                    className="w-4 h-4 accent-primary cursor-pointer"
                    checked={settings?.formSubmissions[channel] ?? false}
                    disabled={!settings || saving}
                    onChange={(event) => void toggle(channel, event.target.checked)}
                />
                {t(`hub.notify.${channel}`)}
            </label>
        );
    });

    if (compact) {
        return (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><Bell className="w-3.5 h-3.5" aria-hidden="true" />{t("hub.notify.formsShort")}</span>
                {switches}
                <span role="status">{message}</span>
            </div>
        );
    }

    return (
        <section className="space-y-2" aria-labelledby="hub-notify-title">
            <h3 id="hub-notify-title" className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Bell className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                {t("hub.notify.title")}
            </h3>
            <p className="text-xs text-muted-foreground">{t("hub.notify.formsHint")}</p>
            <div className="flex flex-wrap gap-4">{switches}</div>
            <p role="status" className="text-xs text-muted-foreground min-h-[1rem]">{message}</p>
        </section>
    );
}
