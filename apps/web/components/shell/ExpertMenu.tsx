"use client";

import { useTranslation } from "react-i18next";
import { ChevronDown, Code2, LayoutTemplate, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TopTemplate } from "./topTemplates";

interface ExpertMenuProps {
    templates: TopTemplate[];
    /** True inside a project: the blank-project entry then says that it leaves it. */
    insideProject?: boolean;
    onNewBlankProject: () => void;
    onCreateFromTemplate: (template: TopTemplate) => void;
    onShowAllTemplates: () => void;
}

/**
 * "Esperto": direct access to the workspace without the Vibe — a blank project, or one of the
 * templates this user uses most. The Vibe stays the recommended way in (home mode bar).
 */
export function ExpertMenu({ templates, insideProject, onNewBlankProject, onCreateFromTemplate, onShowAllTemplates }: ExpertMenuProps) {
    const { t } = useTranslation();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="bar" className="border-border-strong" aria-label={t("shell.expert.title")}>
                    <Code2 className="h-4 w-4" />
                    <span className="hidden sm:inline">{t("shell.expert.title")}</span>
                    <ChevronDown className="hidden h-3.5 w-3.5 text-faint sm:block" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 p-1.5 text-label">
                <DropdownMenuItem className="items-start gap-2 py-2" onSelect={onNewBlankProject}>
                    <Plus className="mt-0.5 h-4 w-4 text-primary" />
                    <span>
                        <span className="block font-medium text-foreground">{t("shell.expert.blank")}</span>
                        <span className="block text-caption text-faint">
                            {insideProject ? t("shell.expert.blankHintLeave") : t("shell.expert.blankHint")}
                        </span>
                    </span>
                </DropdownMenuItem>
                {templates.length > 0 ? (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-caption font-medium uppercase tracking-wide text-faint">
                            {t("shell.expert.top")}
                        </DropdownMenuLabel>
                        {templates.map((template) => (
                            <DropdownMenuItem key={template.id} className="gap-2" onSelect={() => onCreateFromTemplate(template)}>
                                <LayoutTemplate className="h-4 w-4 text-faint" />
                                <span className="flex-1 truncate">{template.label}</span>
                                {template.uses > 0 ? <span className="text-caption text-faint">{template.uses}×</span> : null}
                            </DropdownMenuItem>
                        ))}
                    </>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2 text-primary" onSelect={onShowAllTemplates}>
                    {t("shell.expert.all")}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
