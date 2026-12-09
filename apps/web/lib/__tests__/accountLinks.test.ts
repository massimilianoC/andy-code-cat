import { describe, expect, it } from "vitest";
import { readLinkToken } from "../accountLinks";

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
