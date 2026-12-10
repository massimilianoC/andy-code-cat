import { describe, expect, it, vi } from "vitest";
import { SpendModes } from "../SpendModes";
import { resolveInstallationDefault, type InstallationSpendMode, type SpendMode } from "../../../domain/billing/SpendMode";
import { adminDefaultSpendModeReader, resolveBillingSettings } from "../billingSettings";

/**
 * The installation default (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §9.4): account record >
 * PlatformConfig.billing.defaultSpendMode > DEFAULT_SPEND_MODE > unlimited; the kill switch then
 * turns an effective unlimited into prepaid.
 */
function modesWith(options: {
    record?: SpendMode;
    admin?: InstallationSpendMode | null;
    environment?: InstallationSpendMode;
    forcePrepaid?: boolean;
    clock?: () => number;
    adminDefault?: () => Promise<InstallationSpendMode | null>;
}) {
    const adminDefault = options.adminDefault ?? vi.fn(async () => options.admin ?? null);
    const modes = new SpendModes({
        repository: {
            get: async () => options.record ?? null,
            set: async () => undefined,
            deleteByAccount: async () => undefined,
        },
        forcePrepaid: options.forcePrepaid ?? false,
        clock: options.clock ?? (() => 0),
        ...(options.environment ? { environmentDefault: options.environment } : {}),
        adminDefault,
    });
    return { modes, adminDefault };
}

describe("installation default spend mode", () => {
    it("with nothing set, an account without a record is unlimited", async () => {
        const { modes } = modesWith({});
        expect(await modes.resolve("acc")).toMatchObject({ mode: "unlimited", source: "installation", installationDefault: { mode: "unlimited", source: "builtin" } });
    });

    it("the environment applies when the superadmin set nothing", async () => {
        const { modes } = modesWith({ environment: "prepaid" });
        expect(await modes.resolve("acc")).toMatchObject({ mode: "prepaid", source: "installation", installationDefault: { source: "environment" } });
    });

    it("the superadmin's setting overrides the environment, both ways", async () => {
        expect((await modesWith({ environment: "prepaid", admin: "unlimited" }).modes.resolve("acc")).mode).toBe("unlimited");
        expect(await modesWith({ environment: "unlimited", admin: "prepaid" }).modes.resolve("acc"))
            .toMatchObject({ mode: "prepaid", installationDefault: { mode: "prepaid", source: "admin" } });
    });

    it("the account's own record overrides any default, and the source says so", async () => {
        const { modes, adminDefault } = modesWith({ record: "unlimited", admin: "prepaid", environment: "prepaid" });
        expect(await modes.effective("acc")).toBe("unlimited");
        // The gate does not read the default when the record decides.
        expect(adminDefault).not.toHaveBeenCalled();
        expect(await modes.resolve("acc")).toMatchObject({ mode: "unlimited", source: "account", stored: "unlimited" });
    });

    it("the kill switch turns an unlimited default into prepaid and leaves blocked alone", async () => {
        expect(await modesWith({ forcePrepaid: true }).modes.effective("acc")).toBe("prepaid");
        expect(await modesWith({ forcePrepaid: true, record: "blocked" }).modes.effective("acc")).toBe("blocked");
    });

    it("is cached; a superadmin change in this process applies at once", async () => {
        let admin: InstallationSpendMode | null = null;
        const adminDefault = vi.fn(async () => admin);
        const { modes } = modesWith({ adminDefault });
        expect(await modes.effective("acc")).toBe("unlimited");
        admin = "prepaid";
        expect(await modes.effective("acc")).toBe("unlimited");
        expect(adminDefault).toHaveBeenCalledTimes(1);
        modes.invalidateInstallationDefault();
        expect(await modes.effective("acc")).toBe("prepaid");
    });

    it("an unreadable setting uses the last-known default within the grace, then refuses", async () => {
        let now = 0;
        let fail = false;
        const { modes } = modesWith({ clock: () => now, adminDefault: async () => { if (fail) throw new Error("mongo down"); return "prepaid"; } });
        expect(await modes.effective("acc")).toBe("prepaid");
        fail = true;
        now = 60_000; // past the 30 s cache, within the 5 min grace
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        expect(await modes.effective("acc")).toBe("prepaid");
        now = 10 * 60_000;
        await expect(modes.effective("acc")).rejects.toThrow("mongo down");
        warn.mockRestore();
    });

    it("the superadmin's settings report the stored value, the applied one and its source", () => {
        expect(resolveBillingSettings(null, "unlimited")).toEqual({ defaultSpendMode: null, effectiveDefaultSpendMode: "unlimited", source: "environment" });
        expect(resolveBillingSettings({}, undefined)).toEqual({ defaultSpendMode: null, effectiveDefaultSpendMode: "unlimited", source: "builtin" });
        expect(resolveBillingSettings({ billing: { defaultSpendMode: "prepaid" } }, "unlimited")).toEqual({ defaultSpendMode: "prepaid", effectiveDefaultSpendMode: "prepaid", source: "admin" });
        expect(resolveInstallationDefault(null, null)).toEqual({ mode: "unlimited", source: "builtin" });
    });

    it("ignores a stored default that is not unlimited or prepaid, with a warning", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        for (const value of ["blocked", "PREPAID", 3]) {
            const read = adminDefaultSpendModeReader({ get: async () => ({ billing: { defaultSpendMode: value } }) as never });
            expect(await read(), String(value)).toBeNull();
            expect(resolveBillingSettings({ billing: { defaultSpendMode: value as never } }, "prepaid")).toEqual({ defaultSpendMode: null, effectiveDefaultSpendMode: "prepaid", source: "environment" });
        }
        expect(warn).toHaveBeenCalledTimes(3);
        warn.mockClear();
        expect(await adminDefaultSpendModeReader({ get: async () => ({ billing: { defaultSpendMode: "prepaid" } }) as never })()).toBe("prepaid");
        expect(await adminDefaultSpendModeReader({ get: async () => null })()).toBeNull();
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
    });
});
