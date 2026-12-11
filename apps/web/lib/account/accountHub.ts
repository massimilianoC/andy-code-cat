/**
 * The Account Hub's sections and address (docs/specs/ACCOUNT_HUB_AND_PROJECT_TREE.md §4, AH1). Pure.
 *
 * The Hub is the Project Hub dialog with the account's sections (AccountHubDialog), opened on the
 * dashboard by `/dashboard?account=<section>`: the account menu's one entry, the old Consumi tab
 * (`?tab=usage` → Costi) and, for the superadmin, `&user=<id>` (any account, from Utenti).
 */

/** Every section, in the sidebar's order. */
export const ACCOUNT_HUB_SECTIONS = ["info", "brief", "brand", "costs", "reports", "credits", "profile", "security", "preferences"] as const;
export type AccountHubSection = (typeof ACCOUNT_HUB_SECTIONS)[number];

/** Whose Hub: the signed-in user's own, or any account seen by the superadmin. */
export type AccountHubView = "owner" | "superadmin";

export interface AccountHubGroups {
    /** The account project's sections (the "space"). */
    space: AccountHubSection[];
    /** The user record's sections (the person). */
    account: AccountHubSection[];
}

/**
 * The sections shown. The owner: credits only for a prepaid account (as the dashboard's Consumi
 * did: an unlimited account has no balance to show). The superadmin on any account: what the admin
 * endpoints can read and act on (costs, credits with the spend mode, profile, sessions); brief, brand,
 * reports and preferences are read through `/users/me` only, so they stay the owner's.
 */
export function accountHubSections(view: AccountHubView, options: { prepaid: boolean }): AccountHubGroups {
    if (view === "superadmin") return { space: ["info", "costs", "credits"], account: ["profile", "security"] };
    return {
        space: ["info", "brief", "brand", "costs", "reports", ...(options.prepaid ? (["credits"] as const) : [])],
        account: ["profile", "security", "preferences"],
    };
}

export function isAccountHubSection(value: unknown): value is AccountHubSection {
    return typeof value === "string" && (ACCOUNT_HUB_SECTIONS as readonly string[]).includes(value);
}

/** The section to open: the asked one when it is shown, else Info. */
export function resolveAccountHubSection(groups: AccountHubGroups, asked: string | null | undefined): AccountHubSection {
    const shown = [...groups.space, ...groups.account];
    return isAccountHubSection(asked) && shown.includes(asked) ? asked : "info";
}

export interface AccountHubTarget {
    section: AccountHubSection;
    /** The superadmin's view of another account; absent = the caller's own. */
    userId?: string;
}

/**
 * What the dashboard's address asks: `?account=<section>[&user=<id>]`, or the old Consumi tab
 * (`?tab=usage`), which now opens Costi. Null when it asks for no Account Hub.
 */
export function parseAccountHubTarget(search: string): AccountHubTarget | null {
    const params = new URLSearchParams(search);
    if (params.get("tab") === "usage") return { section: "costs" };
    if (!params.has("account")) return null;
    const asked = params.get("account");
    const user = params.get("user");
    return {
        section: isAccountHubSection(asked) ? asked : "info",
        ...(user && /^[a-f0-9]{24}$/i.test(user) ? { userId: user.toLowerCase() } : {}),
    };
}

export function accountHubHref(target: Partial<AccountHubTarget> = {}): string {
    const params = new URLSearchParams({ account: target.section ?? "info" });
    if (target.userId) params.set("user", target.userId);
    return `/dashboard?${params.toString()}`;
}
