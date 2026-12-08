import { describe, expect, it } from "vitest";
import { extractPromptUrls, normalizeReferenceUrl, readVibeLinksSchema } from "../webReference";

describe("web reference links in a Vibe prompt", () => {
    it("finds http(s) links in prose, trims the punctuation around them, keeps order and drops duplicates", () => {
        const prompt = "Un sito come https://Studio.Example.com/chi-siamo, ma più caldo (vedi http://bar.example/menu?x=1). "
            + "Anche https://studio.example.com/chi-siamo#team e «https://baz.example/».";
        expect(extractPromptUrls(prompt)).toEqual([
            "https://studio.example.com/chi-siamo",
            "http://bar.example/menu?x=1",
            "https://baz.example/",
        ]);
    });

    it("ignores other schemes, links with credentials and bare domains", () => {
        expect(extractPromptUrls("ftp://a.example/x file:///etc/passwd https://user:pw@a.example/ www.example.com javascript:alert(1)")).toEqual([]);
    });

    it("normalises: no fragment, default port dropped, host lowercased", () => {
        expect(normalizeReferenceUrl("HTTPS://Example.COM:443/Path#frag")).toBe("https://example.com/Path");
        expect(normalizeReferenceUrl("http://example.com:8080/")).toBe("http://example.com:8080/");
        expect(normalizeReferenceUrl("not a url")).toBeNull();
    });

    it("the read-links request needs a prompt and the project", () => {
        expect(readVibeLinksSchema.safeParse({ prompt: "https://a.example", projectId: "p1" }).success).toBe(true);
        expect(readVibeLinksSchema.safeParse({ prompt: "https://a.example" }).success).toBe(false);
        expect(readVibeLinksSchema.safeParse({ prompt: "x", projectId: "p1", urls: ["https://a.example"] }).success).toBe(false);
    });
});
