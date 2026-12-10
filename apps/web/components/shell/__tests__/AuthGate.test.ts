import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sessionAdmits } from "../AuthGate";

const APP = path.resolve(__dirname, "../../../app");

function pages(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return pages(full);
        return /^(page|layout)\.tsx$/.test(name) ? [full] : [];
    });
}

describe("AuthGate", () => {
    it("admits a stored token, and the role when one is required", () => {
        const holds = (role: string) => role === "user";
        expect(sessionAdmits("tok", undefined, holds)).toBe(true);
        expect(sessionAdmits(null, undefined, holds)).toBe(false);
        expect(sessionAdmits("", undefined, holds)).toBe(false);
        expect(sessionAdmits("tok", "superadmin", holds)).toBe(false);
        expect(sessionAdmits("tok", "user", holds)).toBe(true);
    });

    it("is the only sign-in check of the app pages: no page redirects to /login on a missing token itself", () => {
        // A page that checks the token in its own effect paints its shell before the redirect.
        const ownCheck = /if \(!\w+(\(\))?\)\s*\{[^}]*router\.replace\("\/login"\)/;
        const offenders = pages(APP).filter((file) => ownCheck.test(readFileSync(file, "utf8")));
        expect(offenders.map((file) => path.relative(APP, file))).toEqual([]);
    });

    it("guards every signed-in area: the admin layout and the app pages", () => {
        const guarded = ["admin/layout.tsx", "arcade/page.tsx", "dashboard/page.tsx", "onboarding/page.tsx", "launch/[projectId]/page.tsx", "workspace/[projectId]/page.tsx"];
        for (const rel of guarded) {
            expect(readFileSync(path.join(APP, rel), "utf8"), rel).toContain("<AuthGate");
        }
        expect(readFileSync(path.join(APP, "admin/layout.tsx"), "utf8")).toContain('<AuthGate role="superadmin">');
    });
});
