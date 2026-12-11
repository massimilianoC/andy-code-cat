/** The Account Hub's sections and address (ACCOUNT_HUB_AND_PROJECT_TREE.md §9.1, AH1). */
import { describe, expect, it } from "vitest";
import { accountHubHref, accountHubSections, parseAccountHubTarget, resolveAccountHubSection } from "../accountHub";

const ID = "a1b2c3d4e5f6a1b2c3d4e5f6";

describe("accountHubSections", () => {
    it("shows the owner every section, Crediti di servizio only for a prepaid account", () => {
        expect(accountHubSections("owner", { prepaid: true })).toEqual({
            space: ["info", "brief", "brand", "costs", "reports", "credits"],
            account: ["profile", "security", "preferences"],
        });
        expect(accountHubSections("owner", { prepaid: false }).space).not.toContain("credits");
    });

    it("shows the superadmin what the admin routes read: costs and credits always, never the owner's own panels", () => {
        const groups = accountHubSections("superadmin", { prepaid: false });
        expect(groups).toEqual({ space: ["info", "costs", "credits"], account: ["profile", "security"] });
    });

    it("opens the asked section when shown, else Info", () => {
        const unlimited = accountHubSections("owner", { prepaid: false });
        expect(resolveAccountHubSection(unlimited, "costs")).toBe("costs");
        expect(resolveAccountHubSection(unlimited, "credits")).toBe("info");
        expect(resolveAccountHubSection(unlimited, "nonsense")).toBe("info");
        expect(resolveAccountHubSection(accountHubSections("superadmin", { prepaid: false }), "brief")).toBe("info");
    });
});

describe("the Account Hub's address", () => {
    it("redirects the old Consumi tab to Costi", () => {
        expect(parseAccountHubTarget("?tab=usage")).toEqual({ section: "costs" });
    });

    it("reads ?account=<section>[&user=<id>], keeping only a well-formed account id", () => {
        expect(parseAccountHubTarget("?account=security")).toEqual({ section: "security" });
        expect(parseAccountHubTarget("?account=bogus")).toEqual({ section: "info" });
        expect(parseAccountHubTarget(`?account=costs&user=${ID.toUpperCase()}`)).toEqual({ section: "costs", userId: ID });
        expect(parseAccountHubTarget("?account=costs&user=not-an-id")).toEqual({ section: "costs" });
        expect(parseAccountHubTarget("?tab=kiosks")).toBeNull();
        expect(parseAccountHubTarget("")).toBeNull();
    });

    it("writes the address the parser reads", () => {
        expect(accountHubHref()).toBe("/dashboard?account=info");
        const href = accountHubHref({ section: "credits", userId: ID });
        expect(parseAccountHubTarget(href.slice(href.indexOf("?")))).toEqual({ section: "credits", userId: ID });
    });
});
