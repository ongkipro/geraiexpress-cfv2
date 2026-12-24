#!/usr/bin/env node
// Roll-forward check before a deploy (TASK-710, DEC-254, DEC-255): compares the live Worker's TENANT_SCHEMA_VERSION with
// this checkout's. A gerai object refuses code older than its schema (503 TENANT_NOT_READY), so a lower version is never
// published. Shared by `deploy.mjs` and both deploy workflows, which run it before the first remote change:
//   GX_OPS_TOKEN=... node scripts/deploy/roll-forward-check.mjs --env <staging|production>
// Run on its own it also refuses (exit 2) when the live version cannot be read; `deploy.mjs` only warns then, so it
// stays the way to publish a fix while the live Worker does not answer.
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const RULE = "========================================================================"
const boxed = (...lines) => ["", RULE, ...lines, RULE, ""].join("\n")

/** Verdict on a `do-migrate --dry-run --json` payload (null when the probe failed). */
export function rollForwardVerdict(dry, target) {
  if (!dry || !Number.isSafeInteger(dry.pending) || dry.pending < 0) {
    return {
      kind: "unknown",
      message: boxed(
        `WARNING (DEC-254/DEC-255): UNKNOWN ROLLBACK SAFETY on ${target}!`,
        "Pre-deploy DO migration probe failed; verify TENANT_SCHEMA_VERSION manually",
        "before assuming 'wrangler rollback' is safe after this deploy.",
      ),
    }
  }
  const versionKnown = Number.isSafeInteger(dry.targetVersion) && Number.isSafeInteger(dry.localVersion)
  if (versionKnown && dry.localVersion < dry.targetVersion) {
    return {
      kind: "downgrade",
      message: `deploy: refusing to downgrade TENANT_SCHEMA_VERSION v${dry.targetVersion} → v${dry.localVersion} on ${target} — roll-forward only (DEC-254/DEC-255).`,
    }
  }
  const unknown = versionKnown
    ? null
    : boxed(
        `WARNING (DEC-254/DEC-255): UNKNOWN ROLLBACK SAFETY on ${target}!`,
        `Live (v${dry.targetVersion ?? "?"}) or local (v${dry.localVersion ?? "?"}) TENANT_SCHEMA_VERSION unavailable;`,
        "verify manually before assuming 'wrangler rollback' is safe after this deploy.",
      )
  const schemaBump = versionKnown && dry.localVersion > dry.targetVersion
  if (dry.pending > 0 || schemaBump) {
    const detail = schemaBump
      ? `TENANT_SCHEMA_VERSION bump v${dry.targetVersion} → v${dry.localVersion} on ${target}`
      : `${dry.pending} tenant DO migration(s) pending on ${target}`
    return {
      kind: versionKnown ? "roll-forward" : "unknown",
      message:
        boxed(
          `WARNING (DEC-254/DEC-255): ${detail}!`,
          "Once deployed, healthy gerai objects lazy-upgrade on their first request.",
          "This release is ROLL-FORWARD ONLY: 'wrangler rollback' will refuse upgraded",
          "gerai with 503 TENANT_NOT_READY until newer code is redeployed.",
        ) + (unknown ?? ""),
    }
  }
  return unknown ? { kind: "unknown", message: unknown } : { kind: "ok", message: null }
}

const DO_MIGRATE = fileURLToPath(new URL("../do-migrate/do-migrate.mjs", import.meta.url))
const probeLive = (target, env) =>
  JSON.parse(execFileSync(process.execPath, [DO_MIGRATE, "--env", target, "--dry-run", "--json"], { encoding: "utf8", env }))

/** Prints the verdict; false = do not publish. `requireKnown`: an unreadable live version also refuses. */
export function checkTenantMigrationSafety(target, { env = process.env, requireKnown = false, probe = probeLive, log = console.warn } = {}) {
  let dry = null
  try {
    dry = probe(target, env)
  } catch {
    // The driver already printed its code (never the token); the verdict below says what it means for this deploy.
  }
  const v = rollForwardVerdict(dry, target)
  if (v.message) log(v.message)
  if (v.kind === "downgrade") return false
  if (v.kind === "unknown" && requireKnown) {
    log("deploy: refusing to publish — the live TENANT_SCHEMA_VERSION could not be read, so a downgrade cannot be ruled out.")
    return false
  }
  return true
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { env: { type: "string" } } })
  if (values.env !== "staging" && values.env !== "production") {
    console.error("roll-forward-check: --env must be 'staging' or 'production'")
    process.exit(2)
  }
  if (!checkTenantMigrationSafety(values.env, { requireKnown: true })) process.exit(2)
  console.log(`roll-forward-check: PASS (${values.env})`)
}
