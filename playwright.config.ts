import { defineConfig, devices } from "@playwright/test"
import { pruneStaleE2eState } from "./scripts/dev/clean-e2e-state.mjs"

// Milestone matrix (ROADMAP): 390 / 768 / 1280. Hosts are *.localhost served by `wrangler dev`.
const port = Number(process.env.GX_E2E_PORT ?? 8787)
// Fresh local state per run (rate limits and data from an earlier run must not leak into this one).
const state = `.wrangler/state-e2e-${process.env.GX_E2E_RUN ?? Date.now().toString(36)}`
process.env.GX_E2E_RUN ??= state.slice(-8)
// DEC-249: drop abandoned `.wrangler/state-e2e-*` folders older than 2 h — never this run's, never one a live
// `wrangler dev` persists to, and not at all when attaching to an existing server (GX_REUSE_SERVER).
if (!(process.env.GX_REUSE_SERVER && process.env.GX_REUSE_SERVER !== "0")) pruneStaleE2eState({ keep: state })
// DEC-249 fast iteration: GX_SKIP_BUILD=1 reuses the last `pnpm build` (focused runs and UI mutations boot in seconds);
// GX_REUSE_SERVER=1 attaches to a `wrangler dev` already listening on GX_E2E_PORT.
const buildCmd = process.env.GX_SKIP_BUILD && process.env.GX_SKIP_BUILD !== "0" ? "" : "pnpm build && "

// Chromium projects: locally the installed Google Chrome is used (no browser download); CI installs Playwright's Chromium.
const chromium = { ...devices["Desktop Chrome"], ...(process.env.CI ? {} : { channel: "chrome" }), launchOptions: { args: ["--password-store=basic"] } }

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: `http://app.geraiexpress.localhost:${port}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone-390", use: { ...chromium, viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "tablet-768", use: { ...chromium, viewport: { width: 768, height: 1024 } } },
    { name: "desktop-1280", use: { ...chromium, viewport: { width: 1280, height: 800 } } },
    // TASK-728: Safari's engine on the phone specs (header search, keyboard fit, print sheet, period calendar) and the public pages. Same 390×844 size as
    // phone-390.
    {
      name: "iphone-webkit",
      testMatch: /(mobile-search|print|dashboard|brand|gerai-terdekat)\.spec\.ts/,
      use: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    command: `${buildCmd}pnpm exec wrangler d1 migrations apply DB --local --env= --persist-to ${state} && pnpm exec wrangler dev --local --port ${port} --ip 127.0.0.1 --persist-to ${state}`,
    url: `http://geraiexpress.localhost:${port}/healthz`,
    reuseExistingServer: Boolean(process.env.GX_REUSE_SERVER && process.env.GX_REUSE_SERVER !== "0"),
    timeout: 180_000,
  },
})
