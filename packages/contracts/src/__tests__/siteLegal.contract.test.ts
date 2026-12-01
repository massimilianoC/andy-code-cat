import { describe, expect, it } from "vitest";
import { applySiteLegalLinks, sitePolicyPath } from "../siteLegal";

describe("site legal links (data-andy-legal)", () => {
    it("points each marker at its section of the site's policy, replacing href/target/rel", () => {
        const html = `<footer><a data-andy-legal="privacy" href="/old" class="x">Privacy</a> <a class='y' data-andy-legal='cookie' target="_self">Cookie</a> <a data-andy-legal=ai>AI</a> <a data-andy-legal="nonsense">Tutto</a></footer>`;
        const out = applySiteLegalLinks(html, sitePolicyPath("abc123"));
        expect(out).toContain(`<a class="x" href="/p/abc123/_pf/legal#privacy" target="_blank" rel="noopener">`.replace(`<a class="x"`, `<a data-andy-legal="privacy" class="x"`));
        expect(out).toContain(`href="/p/abc123/_pf/legal#cookie"`);
        expect(out).toContain(`href="/p/abc123/_pf/legal#ai"`);
        expect(out).toContain(`href="/p/abc123/_pf/legal" target="_blank"`);
        expect(out).not.toContain("/old");
        expect(out).not.toContain(`target="_self"`);
        expect(applySiteLegalLinks(out, sitePolicyPath("abc123"))).toBe(out);
    });

    it("leaves a preview link inert and other links untouched", () => {
        const html = `<a href="https://example.test">x</a><a data-andy-legal="privacy">Privacy</a>`;
        const out = applySiteLegalLinks(html, null);
        expect(out).toContain(`<a href="https://example.test">x</a>`);
        expect(out).toContain(`href="#"`);
        expect(out).toContain(`aria-disabled="true"`);
        expect(applySiteLegalLinks("<p>no links</p>", "legal.html")).toBe("<p>no links</p>");
    });
});
