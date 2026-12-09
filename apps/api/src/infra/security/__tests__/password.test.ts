/**
 * The unknown-address path of a sign-in spends a real bcrypt comparison of the same cost as a real
 * account's (SERVICE_PLANS_AND_PAYMENTS.md §2.5), so its timing matches a wrong password.
 */
import { describe, expect, it } from "vitest";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword, verifyPasswordForUnknownAccount } from "../password";

const cost = (hash: string) => Number(/^\$2[aby]\$(\d{2})\$/.exec(hash)?.[1]);

describe("unknown-account comparison", () => {
    it("uses a dummy hash with the cost of real password hashes", async () => {
        const real = await hashPassword("Str0ng!Passw0rd-xyz");
        expect(cost(DUMMY_PASSWORD_HASH)).toBe(cost(real));
        expect(cost(real)).toBe(12);
    });

    it("always answers false, whatever the password", async () => {
        expect(await verifyPasswordForUnknownAccount("Str0ng!Passw0rd-xyz")).toBe(false);
        expect(await verifyPasswordForUnknownAccount("")).toBe(false);
    });

    it("takes the time of a real comparison (same order of magnitude)", async () => {
        const real = await hashPassword("Str0ng!Passw0rd-xyz");
        const time = async (run: () => Promise<unknown>) => {
            const start = process.hrtime.bigint();
            await run();
            return Number(process.hrtime.bigint() - start) / 1e6;
        };
        // Warm both paths once, then compare; bcrypt cost 12 is tens of milliseconds at least.
        await verifyPassword("wrong", real);
        await verifyPasswordForUnknownAccount("wrong");
        const wrongPassword = await time(() => verifyPassword("Wrong!Passw0rd-1", real));
        const unknownAccount = await time(() => verifyPasswordForUnknownAccount("Wrong!Passw0rd-1"));
        expect(unknownAccount).toBeGreaterThan(wrongPassword / 4);
        expect(unknownAccount).toBeGreaterThan(10);
    });
});
