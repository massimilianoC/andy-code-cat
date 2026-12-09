import { describe, expect, it } from "vitest";
import { readLinkToken, rememberLoginEmail, takeLoginEmail } from "../accountLinks";

const TOKEN = "Abc_def-0123456789Abc_def-0123456789abcdefg";

describe("account link tokens", () => {
    it("are read from the #t= fragment", () => {
        expect(readLinkToken(`#t=${TOKEN}`)).toBe(TOKEN);
        expect(readLinkToken(`t=${TOKEN}`)).toBe(TOKEN);
        expect(readLinkToken(`#x=1&t=${TOKEN}`)).toBe(TOKEN);
    });

    it("are null when missing or of the wrong shape", () => {
        expect(readLinkToken("")).toBeNull();
        expect(readLinkToken("#")).toBeNull();
        expect(readLinkToken("#t=")).toBeNull();
        expect(readLinkToken("#t=short")).toBeNull();
        expect(readLinkToken(`#t=${TOKEN}<script>`)).toBeNull();
        expect(readLinkToken(`#t=${"a".repeat(129)}`)).toBeNull();
    });
});

describe("the sign-up address handed to the sign-in page", () => {
    function memory() {
        const items = new Map<string, string>();
        return {
            items,
            getItem: (key: string) => items.get(key) ?? null,
            setItem: (key: string, value: string) => { items.set(key, value); },
            removeItem: (key: string) => { items.delete(key); },
        };
    }

    it("is read once from session storage, then gone", () => {
        const storage = memory();
        rememberLoginEmail(" ada@example.test ", storage);
        expect(takeLoginEmail(storage)).toBe("ada@example.test");
        expect(takeLoginEmail(storage)).toBeNull();
        expect(storage.items.size).toBe(0);
    });

    it("is null without storage or when storage refuses", () => {
        expect(takeLoginEmail(null)).toBeNull();
        const broken = {
            getItem: (): string | null => { throw new Error("denied"); },
            setItem: () => { throw new Error("denied"); },
            removeItem: () => undefined,
        };
        expect(() => rememberLoginEmail("ada@example.test", broken)).not.toThrow();
        expect(takeLoginEmail(broken)).toBeNull();
    });
});
