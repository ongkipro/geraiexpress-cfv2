import path from "node:path"
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

const root = path.resolve(import.meta.dirname, "../..")

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: path.join(root, "wrangler.jsonc"), environment: "" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(path.join(root, "packages/db/migrations/control")),
          AUTH_SESSION_PEPPER: "test-pepper-0123456789abcdef0123456789abcdef",
          KEK_SECRET: "test-kek-not-a-secret",
          PROBE_SECRET: "test-probe-secret",
          TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
          MENGANTAR_PARTNER_SECRET: "test-partner-secret",
          PARTNER_RELAY_URL: "http://relay.test",
          PARTNER_RELAY_SECRET: "test-relay-secret",
          CF_SAAS_API_TOKEN: "test-cf-token",
          OPS_TOKEN: "test-ops-token",
          ALERT_WEBHOOK_URL: "",
          MENGANTAR_PARTNER_WEBHOOK_SECRET: "test-partner-webhook-secret",
          GX_LOAD: process.env.GX_LOAD ?? "",
          GX_LOAD_BARE: process.env.GX_LOAD_BARE ?? "",
        },
      },
    })),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
    // Multi-step flows (dispatch + sync + projection) on a shared machine: 5 s produced load-only timeouts.
    testTimeout: 15_000,
    // DEC-249: at most 3 workerd pools locally (4 in CI) — 8 on a shared 8-core host starved each other ("bad port",
    // EnvironmentTeardownError) and forced reruns. Override with GX_VITEST_WORKERS.
    maxWorkers: Number(process.env.GX_VITEST_WORKERS ?? (process.env.CI ? 4 : 3)),
    // A console line still on its way to the reporter when a workerd pool closes is not a test failure: Vitest raises
    // it as an unhandled rejection after every test passed and fails the run (hosted CI 2026-12-08, twice before).
    // Only that exact error is ignored; any other unhandled error still fails the run. A late log can still hint at
    // work that outlives a request: a test that depends on `waitUntil` work must await and assert it.
    onUnhandledError: (error) =>
      error.name === "EnvironmentTeardownError" && error.type === "Unhandled Rejection" && error.message === '[vitest-worker]: Closing rpc while "onUserConsoleLog" was pending' ? false : undefined,
  },
})
