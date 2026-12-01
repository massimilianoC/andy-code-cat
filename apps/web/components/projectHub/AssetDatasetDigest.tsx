"use client";

/**
 * What the platform extracted from a data file (CSV, Excel, JSON, XML, SQL), shown in MEDIA: the
 * same digest the model reads instead of the rows (docs/specs/DATA_IMPORT_ENGINE.md).
 */
import React from "react";
import { useTranslation } from "react-i18next";
import type { ProjectAssetDto } from "@/lib/api/assets";

type Dataset = NonNullable<NonNullable<ProjectAssetDto["enrichmentTrace"]>["dataset"]>;
type Column = Dataset["tables"][number]["columns"][number];

export function AssetDatasetDigest({ dataset }: { dataset: Dataset }) {
    const { t, i18n } = useTranslation();
    const n = (value: number) => value.toLocaleString(i18n.language || undefined);
    const describe = (column: Column): string => {
        const name = column.label || column.key;
        if (column.uniqueCandidate && column.valueType === "string") return t("config.media.dataset.identifier", { name });
        if (column.valueType === "number" && column.min !== undefined && column.min !== null) {
            return t("config.media.dataset.number", { name, min: column.min, max: column.max, median: column.median ?? "—" });
        }
        if (column.valueType === "date" && column.min) {
            return t("config.media.dataset.date", { name, min: String(column.min).slice(0, 10), max: String(column.max).slice(0, 10) });
        }
        if (column.enumCandidate && column.topValues?.length) {
            return t("config.media.dataset.category", { name, values: column.topValues.slice(0, 4).map((top) => `${top.value} ×${top.count}`).join(", ") });
        }
        return t("config.media.dataset.text", { name, count: column.distinctCount });
    };
    return (
        <div className="space-y-1 pt-1 border-t border-border">
            <p className="text-[9px] uppercase text-muted-foreground tracking-wide">{t("config.media.dataset.heading")}</p>
            {dataset.tables.slice(0, 2).map((table) => (
                <div key={table.name} className="space-y-0.5">
                    <p className="text-[10px] font-medium text-foreground leading-tight">
                        {t("config.media.dataset.table", { name: table.name, rows: n(table.rowCount), columns: n(table.columnCount) })}
                    </p>
                    <ul className="space-y-0.5">
                        {table.columns.slice(0, 8).map((column) => (
                            <li key={column.key} className="text-[10px] text-muted-foreground leading-tight truncate" title={describe(column)}>· {describe(column)}</li>
                        ))}
                    </ul>
                    {table.columns.length > 8 ? <p className="text-[10px] text-muted-foreground">{t("config.media.dataset.more", { count: table.columns.length - 8 })}</p> : null}
                </div>
            ))}
            {dataset.llmAppendix?.analyticalSummary ? (
                <p className="text-[10px] text-foreground leading-tight line-clamp-4">{dataset.llmAppendix.analyticalSummary}</p>
            ) : null}
        </div>
    );
}
