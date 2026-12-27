# GeraiExpress — Text-Only Wordmark Concepts (2026-12-27)

Unapplied alternatives exploring a **pure text-only wordmark** (no separate icon mark), each paired with its own derived square favicon on light (`#FFFFFF`) and dark (`#012676`) surfaces. All SVGs use **pure outlined vector paths** (zero `<text>` elements, zero font dependency) and include an accessible `<title>`.

Visual comparison (with the applied Part 1 landing wordmark + `GE` lettermark as Row 0): [comparison.png](./comparison.png)

## Summary of Alternatives

| # | Concept | Files | Type Character | Light / Dark Treatment | `16 px` & `32 px` Favicon Legibility |
|---|---|---|---|---|---|
| **0** | **Applied Baseline** (Part 1, live on this branch) | `apps/*/public/{logo,favicon}.svg` | Outlined Plus Jakarta Sans ExtraBold Italic, 3-bar slanted `E`, cyan `i`-dot | `#012676` / `#0B4FE3` / `#00a6ff` on light; `#fff` / `#fff` / `#00a6ff` on dark | **`GE` readable at both `32 px` and `16 px`** on light and dark browser tabs (no single-`G` fallback required). |
| **1** | **Loket Tegak** | `01-loket-tegak-{wordmark,favicon}-{light,dark}.svg` | Upright geometric sans (`URW Gothic` Demi + Book), zero slant, calm weight contrast | `#012676` / `#0B4FE3` on light; `#fff` / `#60a5fa` on dark; `by Mengantar` outlined below | **`Ge` monogram:** crisp at `32 px`; thin `e` stroke slightly softens at `16 px`, especially on navy tab. |
| **2** | **Laju Bersih** | `02-laju-bersih-{wordmark,favicon}-{light,dark}.svg` | Condensed kinetic italic (`Ubuntu Sans Condensed ExtraBold Italic`), standard solid `E` | `#012676` / `#0B4FE3` on light; `#fff` / `#93c5fd` on dark; `by Mengantar` outlined below | **`GE` monogram:** strong contrast and readable at both `32 px` and `16 px` on light and dark tabs. |
| **3** | **Papan Toko** | `03-papan-toko-{wordmark,favicon}-{light,dark}.svg` | Bold neo-grotesque (`Nimbus Sans Bold`), tight tracking, square `#00a6ff` period stamp | `#012676` / `#0B4FE3` / `#00a6ff` on light; `#fff` / `#93c5fd` / `#00a6ff` on dark; `by Mengantar` outlined below | **`G.` monogram:** **strongest `16 px` clarity of all three concepts** — thick single letterform + distinct cyan dot. |

## Recommendation

- **Keep Row 0 (Applied Baseline)** for launch: it already matches the landing page, removes the old curved swoosh icon completely, keeps the memorable 3-bar slanted `E` silhouette, and its derived `GE` lettermark reads cleanly at `16 px` and `32 px` on both light and dark tabs.
- **If the owner later wants to drop the 3-bar `E` gimmick:** pick **Concept 3 (Papan Toko)** for the sharpest `16 px` favicon (`G.`) and classic shopfront authority — or **Concept 2 (Laju Bersih)** if preserving the forward-leaning logistics speed is preferred.

## Notes

- None of Concepts 1–3 are wired into any app route or asset; they are stored purely for owner review.
- `by Mengantar` is outlined inside every concept wordmark so the tagline stays consistent on light and dark backgrounds.
- Visual acceptance verdict: **UNVERIFIED** (pending owner review).
