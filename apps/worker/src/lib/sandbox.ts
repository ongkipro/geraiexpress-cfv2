/**
 * Whether this deployment may run the sandbox tools (status simulation, mock ticket answers). The environments that
 * may are named, so an unknown or missing `GX_ENV` closes them instead of opening them.
 */
export const sandboxEnv = (env: { GX_ENV?: string }): boolean => env.GX_ENV === "local" || env.GX_ENV === "staging"
