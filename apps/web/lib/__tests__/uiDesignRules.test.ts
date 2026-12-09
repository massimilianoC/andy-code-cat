import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Enforces the non-negotiable rules of docs/guides/UI_DESIGN_SYSTEM.md (and AGENTS.md "Frontend
 * UI Framework") on the code written for the new interface. Every folder of the redesign is added
 * here; legacy folders join when they are migrated.
 */
const GOVERNED_DIRS = ["components/shell", "components/dashboard-v2", "components/hub-v2", "components/workspace-v2", "components/admin-v2", "components/kiosk", "components/web-reference", "components/cost-reports", "components/account", "components/generator"];

const RULES: Array<{ name: string; pattern: RegExp; hint: string }> = [
    { name: "raw <button>", pattern: /<button[\s>]/, hint: "use components/ui/button" },
    { name: "raw <input>", pattern: /<input[\s>]/, hint: "use components/ui/input" },
    { name: "raw <label>", pattern: /<label[\s>]/, hint: "use components/ui/label" },
    { name: "raw <select>", pattern: /<select[\s>]/, hint: "use a shadcn/ui primitive" },
    { name: "inline style", pattern: /style=\{\{/, hint: "use Tailwind classes" },
    { name: "hex colour", pattern: /#[0-9a-fA-F]{3,8}\b/, hint: "use a semantic token (tailwind.config.ts)" },
];

const root = path.resolve(__dirname, "../..");

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return name === "__tests__" ? [] : sources(full);
        return /\.tsx?$/.test(name) ? [full] : [];
    });
}

describe("UI design system rules", () => {
    for (const dir of GOVERNED_DIRS) {
        it(`${dir} follows the rules`, () => {
            const violations: string[] = [];
            for (const file of sources(path.join(root, dir))) {
                readFileSync(file, "utf8")
                    .split("\n")
                    .forEach((line, index) => {
                        if (/^\s*(\/\/|\*)/.test(line)) return;
                        for (const rule of RULES) {
                            if (rule.pattern.test(line)) {
                                violations.push(`${path.relative(root, file)}:${index + 1} ${rule.name} — ${rule.hint}`);
                            }
                        }
                    });
            }
            expect(violations).toEqual([]);
        });
    }
});
