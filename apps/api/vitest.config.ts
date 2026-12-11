import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        globals: true,
        environment: "node",
        include: ["src/**/*.test.ts"],
        testTimeout: 15000,
        // MongoMemoryServer downloads a real mongod binary on first run (E2E
        // route tests under src/presentation/http/routes/__tests__), which can
        // take well past the 10s vitest default hook timeout.
        hookTimeout: 60000,
        // Unit test files (not *.e2e.test.ts) get an in-memory ledger for the provider gateway
        // (`testLedger.rows`), so no unit test can write a real cost row by accident.
        // Every ephemeral test listener on 127.0.0.1: no port shared across workers (loopbackListenSetup.ts).
        setupFiles: ["src/testing/loopbackListenSetup.ts", "src/testing/providerGatewaySetup.ts"],
    },
});
