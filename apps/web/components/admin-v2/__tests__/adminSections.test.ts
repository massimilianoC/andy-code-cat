import { describe, expect, it } from "vitest";
import { activeSection, ADMIN_SECTIONS, adminSearchEntries } from "../adminSections";
import { cleanPerType } from "../costPolicy";

describe("admin sections", () => {
    it("maps every admin route to one section", () => {
        expect(activeSection("/admin", null)?.key).toBe("overview");
        expect(activeSection("/admin/users", null)?.key).toBe("users");
        expect(activeSection("/admin/config", null)?.key).toBe("settings");
        expect(activeSection("/admin/costs", null)?.key).toBe("costs");
        expect(activeSection("/admin/integrations", null)?.key).toBe("media");
    });

    it("keeps old routes inside the section that replaced them", () => {
        expect(activeSection("/admin/guided-mode", null)?.key).toBe("prompts");
        expect(activeSection("/admin/governance", null)?.key).toBe("prompts");
    });

    it("splits the records tabs into two sections, emails by default", () => {
        expect(activeSection("/admin/records", null)?.key).toBe("emails");
        expect(activeSection("/admin/records", "emails")?.key).toBe("emails");
        expect(activeSection("/admin/records", "exports")?.key).toBe("exports");
    });

    it("has exactly one active section per route", () => {
        for (const [path, tab] of [["/admin", null], ["/admin/records", "exports"], ["/admin/projects", null]] as const) {
            expect(ADMIN_SECTIONS.filter((s) => activeSection(path, tab)?.key === s.key)).toHaveLength(1);
        }
    });
});

describe("cost policy", () => {
    it("drops undefined fields and empty policies before saving", () => {
        expect(cleanPerType({ "llm.chat": { markupPct: 0.1, infraPct: undefined }, "image.gen": {} })).toEqual({ "llm.chat": { markupPct: 0.1 } });
    });
});

describe("adminSearchEntries", () => {
    it("turns every section into an admin search entry pointing at its page", () => {
        const entries = adminSearchEntries((key) => `L:${key}`, (key) => `K:${key}`);
        expect(entries).toHaveLength(ADMIN_SECTIONS.length);
        expect(entries.every((e) => e.kind === "admin")).toBe(true);
        expect(entries.find((e) => e.label === "L:users")).toMatchObject({ id: "/admin/users", keywords: "K:users" });
        expect(entries.find((e) => e.label === "L:exports")?.id).toBe("/admin/records?tab=exports");
    });
});

