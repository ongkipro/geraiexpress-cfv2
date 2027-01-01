declare namespace Cloudflare {
  interface Env {
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[]
  }
}

declare module "*?raw" {
  const text: string
  export default text
}

/** Vite: the repository files matching `pattern`, as text. */
interface ImportMeta {
  glob(pattern: string, options: { query: "?raw"; import: "default"; eager: true }): Record<string, string>
  /** Lazy form: only the file names are used. */
  glob(pattern: string): Record<string, () => Promise<unknown>>
}
