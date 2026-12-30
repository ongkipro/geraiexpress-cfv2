import { resolve } from "node:path"
import { defineConfig } from "vite"

// One file at a fixed address for the public site (`BRAND_ASSETS`), added to the app build after it.
export default defineConfig({
  build: {
    outDir: resolve(import.meta.dirname, "../../dist/assets/app"),
    emptyOutDir: false,
    copyPublicDir: false,
    sourcemap: false,
    target: "es2022",
    lib: { entry: resolve(import.meta.dirname, "src/brand/cetak.ts"), formats: ["iife"], name: "gxCetakBundle", fileName: () => "cetak.js" },
  },
})
