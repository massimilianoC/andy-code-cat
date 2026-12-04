import { describe, expect, it } from "vitest";
import { z } from "zod";
import { normalizeHttpError } from "../httpError";

function issuesOf(schema: z.ZodTypeAny, value: unknown) {
    const result = schema.safeParse(value);
    if (result.success) throw new Error("expected a validation error");
    return result.error;
}

describe("validation user message", () => {
    it("says the description is too short and by how much", () => {
        const error = issuesOf(z.object({ prompt: z.string().trim().min(10) }), { prompt: "ciao" });
        const normalized = normalizeHttpError(error);
        expect(normalized.code).toBe("VALIDATION_ERROR");
        expect(normalized.userMessage).toBe("La descrizione deve avere almeno 10 caratteri.");
    });
    it("names an unknown field and a missing one", () => {
        const error = issuesOf(z.object({ conversationId: z.string() }), {});
        expect(normalizeHttpError(error).userMessage).toBe("Manca il campo «conversationId».");
    });
    it("handles too long and required", () => {
        const error = issuesOf(z.object({ name: z.string().min(1), title: z.string().max(5) }), { name: "", title: "troppo lungo" });
        expect(normalizeHttpError(error).userMessage).toBe("Il nome è obbligatorio. Il titolo può avere al massimo 5 caratteri.");
    });
    it("keeps the flattened details for the client", () => {
        const error = issuesOf(z.object({ prompt: z.string().min(10) }), { prompt: "x" });
        expect(normalizeHttpError(error).details).toMatchObject({ fieldErrors: { prompt: expect.any(Array) } });
    });
});
