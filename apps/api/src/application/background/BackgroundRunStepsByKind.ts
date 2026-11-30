/**
 * The engine drives every run the same way; what a step does depends on the run's kind. Runs stored
 * before kinds existed are `vibe`.
 */
import type { BackgroundRunKind, BackgroundRunStep } from "../../domain/entities/BackgroundRun";
import type { BackgroundRun, BackgroundRunOutputs } from "../../domain/entities/BackgroundRun";
import type { BackgroundRunStepContext, BackgroundRunSteps } from "./BackgroundRunEngine";

export class BackgroundRunStepsByKind implements BackgroundRunSteps {
    constructor(private readonly byKind: Record<BackgroundRunKind, BackgroundRunSteps>) { }

    private of(run: BackgroundRun): BackgroundRunSteps {
        return this.byKind[run.kind ?? "vibe"];
    }

    guard(ctx: BackgroundRunStepContext, step: BackgroundRunStep): Promise<void> {
        return this.of(ctx.run).guard(ctx, step);
    }

    execute(step: BackgroundRunStep, ctx: BackgroundRunStepContext): Promise<Partial<BackgroundRunOutputs>> {
        return this.of(ctx.run).execute(step, ctx);
    }

    measureCostEur(ctx: BackgroundRunStepContext): Promise<number> {
        return this.of(ctx.run).measureCostEur(ctx);
    }

    async onFinished(run: BackgroundRun): Promise<void> {
        await this.of(run).onFinished?.(run);
    }
}
