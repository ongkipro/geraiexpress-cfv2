/**
 * Whether this deployment may run the sandbox tools (status simulation, mock ticket answers). The environments that
 * may are named, so an unknown or missing `GX_ENV` closes them instead of opening them.
 */
export const sandboxEnv = (env: { GX_ENV?: string }): boolean => env.GX_ENV === "local" || env.GX_ENV === "staging"

/**
 * The Mengantar environment of this deployment: what it stamps on a connection and what a webhook delivery must name.
 * It follows the same list, so an unknown or missing `GX_ENV` is held to the production rules (TASK-834).
 */
export const providerEnv = (env: { GX_ENV?: string }): "production" | "sandbox" => (sandboxEnv(env) ? "sandbox" : "production")
