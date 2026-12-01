import { describe, expect, it } from "vitest";
import { senderWithName } from "../senderAddress";

describe("e-mail sender name", () => {
    it("keeps the authenticated mailbox and replaces its display name", () => {
        expect(senderWithName("Old Name <noreply@example.test>", "Andy Code Cat")).toBe('"Andy Code Cat" <noreply@example.test>');
        expect(senderWithName("noreply@example.test", "Andy Code Cat")).toBe('"Andy Code Cat" <noreply@example.test>');
    });

    it("cannot be used to inject headers or break the quoting", () => {
        expect(senderWithName("noreply@example.test", 'A"b\r\nBcc: x@y')).toBe('"AbBcc: x@y" <noreply@example.test>');
        expect(senderWithName("noreply@example.test", "  ")).toBe("noreply@example.test");
    });
});
