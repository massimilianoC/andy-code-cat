/**
 * Dependencies installed before the gateway is first built — the unit-test setup's in-memory sink.
 *
 * Kept free of runtime imports on purpose: the vitest setup file imports this module ahead of every
 * test file, and anything it loaded (config, the cost service, Mongo repositories) would be evaluated
 * before that file's `vi.mock` calls could replace it. Stored on a global symbol so a test that
 * resets its module registry still sees what the setup installed.
 */

import type { ProviderGatewayDeps } from "./ProviderGateway";

const SLOT = Symbol.for("andy-code-cat.providerGateway.defaults");

type Slot = { [SLOT]?: Partial<ProviderGatewayDeps> };

/** Replaces the installed defaults (pass `{}` to clear them). Applies to gateways built afterwards. */
export function setProviderGatewayDefaults(deps: Partial<ProviderGatewayDeps>): void {
    (globalThis as Slot)[SLOT] = deps;
}

export function providerGatewayDefaults(): Partial<ProviderGatewayDeps> {
    return (globalThis as Slot)[SLOT] ?? {};
}
