import { describe, expect, it } from "vitest";
import { appHttpsOrigin, defaultFormSettingsFor, PLATFORM_FORMS_PRIVACY_VERSION } from "../defaultFormSettings";

describe("default form settings (forms are active as soon as declared)", () => {
    it("captures into the data panel with the account owner as controller and the platform privacy page", () => {
        expect(defaultFormSettingsFor({ email: "ada@example.test", firstName: "Ada", lastName: "Lovelace" }, "https://app.example.test")).toEqual({
            enabled: true,
            mode: "capture",
            privacyNotice: {
                version: PLATFORM_FORMS_PRIVACY_VERSION,
                url: "https://app.example.test/privacy/moduli",
                controllerName: "Ada Lovelace",
                contactEmail: "ada@example.test",
            },
        });
        expect(defaultFormSettingsFor({ email: "solo@example.test" }, "https://app.example.test")?.privacyNotice.controllerName).toBe("solo@example.test");
    });

    it("builds nothing without an https app origin, rather than an invalid notice", () => {
        expect(appHttpsOrigin("*")).toBeNull();
        expect(appHttpsOrigin("http://localhost:3000")).toBeNull();
        expect(appHttpsOrigin("http://localhost:3000, https://andy.example.test/")).toBe("https://andy.example.test");
        expect(defaultFormSettingsFor({ email: "ada@example.test" }, null)).toBeNull();
    });
});
