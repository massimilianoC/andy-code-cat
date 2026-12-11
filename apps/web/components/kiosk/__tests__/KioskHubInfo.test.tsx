/**
 * The kiosk address field takes the slug rule's bound from contracts (B5 audit D8): it allowed 63
 * characters where the rule allows 30, so a long address was typed and then refused by the API.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { SLUG_MAX_CHARS, type KioskDto } from "@andy-code-cat/contracts";
import { KioskHubInfo } from "../KioskHubInfo";

const kiosk = {
    id: "k1", title: "Fiera", slug: "fiera-2026", status: "active", isDefault: false, guideProjectId: null,
    path: "/k/fiera-2026", publicUrl: null,
} as unknown as KioskDto;

describe("KioskHubInfo address field", () => {
    it("is bounded by SLUG_MAX_CHARS", () => {
        const html = renderToString(createElement(KioskHubInfo, {
            kiosk, projects: [], save: async () => true, saveSettings: async () => true, onDelete: () => undefined,
        }));
        const field = html.match(/<input[^>]*id="kiosk-hub-slug"[^>]*>/)?.[0] ?? "";
        expect(SLUG_MAX_CHARS).toBe(30);
        expect(field).toContain(`maxLength="${SLUG_MAX_CHARS}"`);
    });
});
