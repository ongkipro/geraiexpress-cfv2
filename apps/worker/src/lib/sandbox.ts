/**
 * Whether this deployment may run the sandbox tools (status simulation, mock ticket answers). The environments that
 * may are named, so an unknown or missing `GX_ENV` closes them instead of opening them.
 */
export const sandboxEnv = (env: { GX_ENV?: string }): boolean => env.GX_ENV === "local" || env.GX_ENV === "staging"

/**
 * The name shown for this deployment (a label, never a rule): an unknown or missing `GX_ENV` is shown as what it is
 * held to, production, not as a local build.
 */
export const envName = (env: { GX_ENV?: string }): "local" | "staging" | "production" => (env.GX_ENV === "local" || env.GX_ENV === "staging" ? env.GX_ENV : "production")

/**
 * The Mengantar environment of this deployment: what it stamps on a connection, and what a partner webhook is held to
 * (a delivery marked `sandbox` is refused where production is expected; one without the mark is not refused for it).
 * It follows the same list, so an unknown or missing `GX_ENV` is held to the production rules (TASK-834).
 */
export const providerEnv = (env: { GX_ENV?: string }): "production" | "sandbox" => (sandboxEnv(env) ? "sandbox" : "production")
