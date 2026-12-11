/**
 * The Account Hub's sections (ACCOUNT_HUB_AND_PROJECT_TREE.md §9.1, AH1): each is an existing
 * component given props (no copy), the superadmin's view uses the console's panels for that account
 * and never offers an owner-only edit.
 */
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type { AccountHubDto } from "@andy-code-cat/contracts";
import { accountSectionBody, type AccountSectionContext } from "../AccountHubDialog";
import { AccountHubInfo, AccountHubPreferences, AccountHubProfile, AccountHubSecurity } from "../AccountHubSections";
import { HubBriefTab } from "@/components/projectHub/HubBriefTab";
import { BrandAssetsManager } from "@/components/brand/BrandAssetsManager";
import { UsageDashboard } from "@/components/dashboard/UsageDashboard";
import { MonthlyCostReports } from "@/components/cost-reports/MonthlyCostReports";
import { ServiceCreditsCard } from "@/components/dashboard-v2/ServiceCreditsCard";
import UserAnalyticsPanel from "@/components/admin/UserAnalyticsPanel";
import { UserCreditsPanel } from "@/components/admin-v2/UserCreditsPanel";

const account: AccountHubDto = {
    user: {
        id: "a1b2c3d4e5f6a1b2c3d4e5f6", email: "ada@example.test", firstName: "Ada", lastName: "Lovelace",
        emailVerified: true, roles: ["user"], isBlocked: false, createdAt: "2026-12-01T10:00:00.000Z",
    },
    project: { id: "f6e5d4c3b2a1f6e5d4c3b2a1", name: "Studio Ada", createdAt: "2026-12-11T10:00:00.000Z" },
};
const ctx = (asSuperadmin: boolean): AccountSectionContext => ({
    account, asSuperadmin, token: "t", save: async () => true, onRevoke: async () => true,
});

describe("accountSectionBody", () => {
    it("gives the owner the existing components, at the account's scope", () => {
        const owner = ctx(false);
        const brief = accountSectionBody("brief", owner);
        expect(brief.type).toBe(HubBriefTab);
        expect(brief.props).toMatchObject({ scope: "account" });
        const brand = accountSectionBody("brand", owner);
        expect(brand.type).toBe(BrandAssetsManager);
        expect(brand.props).toMatchObject({ scope: "user" });
        expect(accountSectionBody("costs", owner).type).toBe(UsageDashboard);
        expect(accountSectionBody("reports", owner).type).toBe(MonthlyCostReports);
        expect(accountSectionBody("credits", owner).type).toBe(ServiceCreditsCard);
        expect(accountSectionBody("info", owner).type).toBe(AccountHubInfo);
        expect(accountSectionBody("profile", owner).type).toBe(AccountHubProfile);
        expect(accountSectionBody("security", owner).type).toBe(AccountHubSecurity);
        expect(accountSectionBody("preferences", owner).type).toBe(AccountHubPreferences);
    });

    it("gives the superadmin the console's panels for that account", () => {
        const costs = accountSectionBody("costs", ctx(true));
        expect(costs.type).toBe(UserAnalyticsPanel);
        expect(costs.props).toMatchObject({ userId: account.user.id });
        const credits = accountSectionBody("credits", ctx(true));
        expect(credits.type).toBe(UserCreditsPanel);
        expect(credits.props).toMatchObject({ userId: account.user.id });
    });
});

describe("Info, Profilo, Sicurezza, Preferenze", () => {
    it("lets the owner edit the space's and the person's names; the e-mail is read-only", () => {
        const info = renderToString(<AccountHubInfo account={account} asSuperadmin={false} save={async () => true} />);
        expect(info).toContain('id="account-hub-name"');
        expect(info).toContain("Studio Ada");
        expect(info).not.toContain("Apri Utenti");
        const profile = renderToString(<AccountHubProfile account={account} asSuperadmin={false} save={async () => true} />);
        expect(profile).toContain('id="account-hub-first"');
        expect(profile).toContain('id="account-hub-last"');
        expect(profile).toContain("ada@example.test");
        expect(profile).not.toMatch(/<input[^>]*value="ada@example.test"/);
    });

    it("shows the superadmin the account read-only, with its state and the way to Utenti", () => {
        const info = renderToString(<AccountHubInfo account={account} asSuperadmin save={async () => true} />);
        expect(info).not.toContain("<input");
        expect(info).toContain("Apri Utenti");
        expect(info).toContain('href="/admin/users"');
        const profile = renderToString(<AccountHubProfile account={account} asSuperadmin save={async () => true} />);
        expect(profile).not.toContain("<input");
        expect(profile).toContain("Lovelace");
    });

    it("offers the owner the password change and the sign-out everywhere; the superadmin only the sign-out", () => {
        const own = renderToString(<AccountHubSecurity account={account} asSuperadmin={false} token="t" onRevoke={async () => true} />);
        expect(own).toContain("Cambia password");
        expect(own).toContain("Esci da tutti i dispositivi");
        const admin = renderToString(<AccountHubSecurity account={account} asSuperadmin token="t" onRevoke={async () => true} />);
        expect(admin).not.toContain("Cambia password");
        expect(admin).toContain("Chiude tutte le sessioni di questo account");
    });

    it("offers the two interface languages", () => {
        const html = renderToString(<AccountHubPreferences token="t" />);
        expect(html).toContain('role="radiogroup"');
        expect(html).toContain("Italiano");
        expect(html).toContain("English");
    });
});
