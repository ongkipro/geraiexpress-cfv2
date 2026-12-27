# Mobile Auth Concept — `/masuk` and `/daftar` (`< 640 px`)

- **Date:** 2026-12-27
- **Branch:** `task-1227-mobile-auth-concept` (built as a concept; accepted by the owner on 2026-12-27 and taken into `main` for staging as DEC-335)
- **Scope:** Phone widths below `640 px` (`max-sm:`). Tablet (`640–959 px`), desktop (`≥ 960 px`), and `variant="owner"` remain unchanged from `main`.
- **Owner request (verbatim):** *"Mobile daftar dan login uiux suruh buat konsep ulang boleh di kerjakan agy di panel 2."*
- **Direction name (built concept):** **Lembar Loket** (Concept A)

---

## 1. Weaknesses Found on Current Mobile Pages

Inspected from live local captures before edits (`/tmp/mobile-auth-concept/before/` at `390x844` and `360x640`):

1. **First impression & awkward picture crop:** Below `960 px`, `/masuk` and `/masuk/kode` render a scalloped awning bar plus an `88 px` `<DoorStrip>` that slices the rolling shutter into a flat horizontal strip of grey lines with no owner, no counter, and no sky context. Rather than communicating "your shop counter is waiting," it reads as a clipped banner occupying vertical space above the form. On `/daftar`, the scalloped awning changes color step by step while `<DaftarStrip>` stays hidden below `890 px` height, leaving the awning disconnected from anything beneath it.
2. **Visual hierarchy & identity split:** At `390x844`, Masuk (`bg-brand-tint-strong` top bar) and Daftar (`bg-brand-tint` top bar) look nearly identical at a glance. The form floats directly on a flat white canvas between a thin tinted bar and a heavy `#F4F6FA` bottom slab, giving weak figure-ground framing.
3. **Vertical centering fights phone ergonomics:** Under DEC-333's `pt` formulas, Masuk and Daftar step 3 drop roughly `110–140 px` below the top bar at `390x844`, creating empty whitespace above the heading while leaving large unused white gaps below the buttons (especially on `/masuk/kode`). At `360x640`, centering collapses to top-aligned anyway, so short and tall phones behave inconsistently.
4. **Virtual keyboard risk:** Centering a form inside `100dvh` wastes vertical budget above the heading. When a mobile keyboard opens (approximated by `390x500`), every pixel of top offset pushes the primary CTA or secondary option below the keyboard fold.
5. **Step readability on `/daftar`:** The classic desktop stepper (`24 px` disc + connector line stacked above the label) consumes ~`52 px` of vertical space on phones, squeezing step 2 (`Titik jemput kurir`) toward the bottom edge at `360x640` where the consent checkbox and action buttons get pushed below the fold.
6. **Thumb reach & control polish:** Inputs and buttons on phones are `44 px` tall with `rounded-lg` corners. On tall phones (`≥ 700 px`), Masuk has ample room for `48 px` (`h-12`) fields and primary action with friendlier corner rounding (`rounded-xl`), while step 2 and short/keyboard viewports should stay compact (`h-11`) so nothing essential scrolls out of view.

---

## 2. Live Mobile Benchmarks (`ui-audit teardown`)

Captured on 2026-12-27 with `ui-audit teardown` into `/tmp/mobile-auth-concept/benchmarks/` (kept out of git). All notes below come from inspecting the rendered `360 px` captures and `facts.json` files.

| Site | URL captured | What was observed at `360 px` | What transfers / what does not |
|---|---|---|---|
| **Mengantar** (login & register) | `app.mengantar.com/login`, `/register` | Clean centered wordmark on tinted header band, top-aligned white form area, hairline separators, primary `#2E47BA` CTA, register link anchored beneath the form, copyright anchored at bottom. | **Transfers:** Clear brand header band, top-anchored form starting right beneath it, secondary sign-up link directly grounded under the form. **Does not transfer:** Register puts 5 fields + referral + consent on one long scrolling page. |
| **Biteship** (login) | `dashboard.biteship.com/login` | Tinted gradient header band carrying logo, social-proof headline (`10.000+ Bisnis`), and a horizontal strip of customer logos, then the form starts inside a clean white surface below. | **Transfers:** Distinct tinted upper band transitioning into a white form surface. **Does not transfer:** Invented/social-proof counters and scrolling logo strip above the fold waste space before the email field. |
| **Majoo** (login) | `dashboard.majoo.id/` | Soft tinted canvas framing a clean white rounded card, centered brand wordmark above, compact form, inline `Memverifikasi Keamanan ...` state directly inside the disabled submit button, sign-up link right below. | **Transfers:** Calm tinted-vs-white figure-ground separation and clear security-check status. **Does not transfer:** `Lupa kata sandi?` floating as its own block below password adds extra vertical gap compared to label-row placement. *(Note: `dashboard.majoo.id/login` returned a 404 page and was excluded.)* |
| **Xendit** (login & register) | `dashboard.xendit.co/login`, `/register` | Crisp top bar (logo left, language switcher right), generous whitespace, top-aligned heading and fields, label-row `Forgot password?`, visible `65 px` human-check box sitting right above the consent and CTA on register. | **Transfers:** Single-row top bar with logo left + compact pill/control right, top-anchored form rhythm, label-row password recovery link, clean inline human-check placement directly above the action. |
| **Midtrans** (login) | `dashboard.midtrans.com/login` | Clean white screen, centered logo + heading, segmented `Merchant / Partner` switch, compact form, bottom utility links. | **Transfers:** Clean legibility and restrained chrome. **Does not transfer:** Tab/segmented switcher between modes (GeraiExpress DEC-282 keeps Masuk and Daftar as separate pages without a tab switch). |
| **Kasir Pintar** (register) | `www.kasirpintar.co.id/register` | Long single-page register form with overlapping floating chat widget and AI button obscuring the consent checkbox and `Daftar Sekarang` button on `360 px`. | **What to avoid:** Floating overlays never belong on mobile auth forms, and long single-page forms bury the submit action. |
| **Kledo** (login) | `app.kledo.com/login` | Subtle patterned backdrop behind a white rounded card with border, vertically centered card on `360 px`, compact OTP/SSO row at bottom. | **Transfers:** Subtle geometric surface texture behind a white container creates depth without heavy imagery. **Does not transfer:** Centering a tall card breaks down once a keyboard shrinks the viewport. |

*(Excluded capture: `partner.komerce.id/login` rendered an empty shell in headless capture and was not cited.)*

---

## 3. Two Distinct Concepts

### Concept A — "Lembar Loket" (Brand Canopy + Rising White Sheet) — *Recommended & Built*
- **Idea (3 lines):** Give phones a full-bleed branded canopy at the top (deep navy `#012676` on Masuk, blueprint grid tint `#EEF1FB` on Daftar) with the brand mark left and a compact orientation pill right (`Selamat siang` / live shop name). Anchor the form from the top inside a full-height rising white sheet (`rounded-t-[24px] flex-1`) that meets a seamless bottom footer band. Replace the tall phone stepper on Daftar with a sleek segmented top progress rail plus compact inline labels.
- **What it costs:** Drops the cropped `<DoorStrip>`, `<DaftarStrip>`, and scalloped `<AwningEdge>` on `< 640 px` (kept on tablet `640–959 px`). Requires a dedicated `phoneApp` top-anchor check in `e2e/auth-stage.spec.ts` instead of DEC-333's vertical-centering assertion below `640 px`.
- **What it risks:** Very tall phones (`430x932`) still show open white space inside the bottom half of the sheet on short pages like `/masuk/kode`. That empty space is calm and framed inside the sheet rather than dangling under a floating block, so it reads intentionally rather than broken.

### Concept B — "Alur Fokus" (Minimal App Bar + Scrollable Form + Sticky Bottom Action Dock)
- **Idea (3 lines):** Keep a flat `48 px` minimal header bar with no canopy illustration, make the form region freely scrollable from the top, and pin the primary submit button (`Masuk`, `Lanjut ke Titik Jemput`, `Kirim Kode`) inside a sticky bottom dock above the thumb zone. On keyboard open, slide or hide the dock (`data-keyboard`) while keeping links reachable in the scroll body.
- **What it costs:** Adds JS/viewport-listener coordination for the sticky dock (`useKeyboardFlag` / `visualViewport`) to prevent double-bars or keyboard overlap on iOS Safari and Android Chrome, and separates the Turnstile challenge box visually from the submit button unless Turnstile is also docked.
- **What it risks:** Creates a weak visual distinction between Masuk and Daftar (both become generic minimal forms), loses GeraiExpress's "loket / blueprint" identity on phones, and risks a sticky button colliding with the inline Turnstile box or covering the last field hint on `360x640` / `390x500`.

---

## 4. Recommendation & Rationale

**Recommendation: Concept A ("Lembar Loket").**

1. **Zero new JS or dependencies:** Pure Tailwind CSS responsive classes (`max-sm:` and `sm:max-[959px]:`) inside existing `auth-card.tsx`, `auth-art.tsx`, `routes/masuk/page.tsx`, and `routes/daftar/page.tsx`.
2. **Instant Masuk vs Daftar recognition:** The navy canopy (`#012676` with crisp white logo badge) versus the blueprint canopy (`#EEF1FB` grid carrying the operator's own typed shop name pill across Steps 1–3) mirrors the desktop DEC-327 narrative without awkwardly cropping SVG shutters.
3. **Resilient across every phone height and state:** Every `390x844` state — including a visible `65 px` Turnstile challenge, one field error, and Daftar Step 2 with error — fits with `0 px` page scroll and `0 px` inner scroll. On `390x500` (keyboard open), Masuk keeps both inputs, `Masuk`, and `Masuk dengan Kode Email` visible in-frame with zero clipping.
4. **Accessible contrast & motion hygiene:** Measured ratios on the new canopy tokens are all well above WCAG AA: white on `#012676` (`13.64:1`), `blue-200` (`#bfdbfe`) on `#012676` (`9.60:1`), `blue-100` (`#dbeafe`) on translucent `white/12` over `#012676` (`8.06:1`), `#012676` on `#eef1fb` (`12.08:1`), and `slate-600` (`#52525b`) on `#eef1fb` (`6.85:1`). Transitions stop under `prefers-reduced-motion: reduce` (`transitionProperty: "none"`).

---

## 5. Answer to Open Question: "Middle or from the top?"

**From the top** (on phones `< 640 px`), anchored right beneath the branded canopy inside the rising white sheet.

Why top beats middle on phones:
1. **Virtual keyboard safety (`390x500`):** When the keyboard takes ~`300–344 px`, top-anchoring keeps the heading, inputs, and primary button inside the visible half. On `/masuk` at `390x500`, both inputs and both buttons fit immediately without scrolling (`masuk-keyboard-390x500.png`). Centering would push the CTA under the keyboard.
2. **Stable `h1` across steps without fragile math:** Masuk, `/masuk/kode`, Daftar Step 1, Step 2, and Step 3 all vary significantly in height. Starting from a consistent top padding (`pt-5` on Masuk and Daftar Steps 1/3; `pt-4` on compact Step 2) anchors the eye at the same place on every screen without per-viewport `calc()` offsets.
3. **Consistency across short and tall phones:** At `360x640`, vertical centering already collapses to top-aligned. Anchoring from the top makes `320x568`, `360x640`, `390x844`, and `430x932` share one predictable layout model.
4. **No "empty hole" feeling:** The full-height rising white sheet (`flex-1`) plus the bottom-anchored footer band frames the space naturally without forcing the form awkwardly down the screen.

*(Desktop `≥ 960 px`, tablet `640–959 px`, and the Super Admin console keep DEC-333 vertical centering untouched.)*

---

## 6. Test Assertion Changes

Only **one** phone-specific assertion was updated in `e2e/auth-stage.spec.ts` (inside the `DEC-333` test):
- **Changed:** For `size.width < 640 && !path.startsWith("http")` (`app.` Masuk and Daftar routes on phone widths), replaced `expect.soft(Math.abs(g.above - g.below)).toBeLessThanOrEqual(size.height / 8)` with `expect.soft(g.above).toBeLessThanOrEqual(40)`.
- **Reason:** Under Concept A ("Lembar Loket"), phone auth forms below `640 px` deliberately anchor from the top of the rising white sheet rather than sitting vertically centered. Desktop, tablet, and `owner.` console continue to assert the original DEC-333 centering tolerance, and all `g.above >= 0`, `g.scroll === 0`, `fits()`, `titleTop()`, `Turnstile`, `WizardBar`, and `comfortable()` assertions remain unchanged.
- `e2e/auth-code.spec.ts` and `e2e/onboarding.spec.ts` were not modified.

---

## 7. Files Changed

- `apps/web-app/src/components/auth/auth-art.tsx` — hide `AwningEdge`, `DoorStrip`, and `DaftarStrip` below `640 px` using `sm:max-[959px]:*` so tablet (`640–959 px`) stays intact and desktop (`≥ 960 px`) never inherits `sm:flex` over `min-[960px]:hidden`.
- `apps/web-app/src/components/auth/auth-card.tsx` — mobile canopy (`#012676` navy on Masuk with white logo badge and `Selamat {part}` cue; `#EEF1FB` blueprint grid on Daftar with live shop-name pill), rising white sheet (`rounded-t-[24px] flex-1`), top-anchored phone spacing (`max-sm:pt-*`), taller `h-12` Masuk fields/CTA on phones `≥ 700 px` tall, compact segmented progress bar inside `WizardBar` (disc moved `max-[359px]:sr-only` so `320 px` never truncates labels), seamless white footer band with `ShieldCheckIcon` beside Daftar's verified note on phones.
- `apps/web-app/src/routes/masuk/page.tsx` — tightened mobile gap on `[data-auth-help]` (`max-sm:gap-0`) and added `max-sm:rounded-xl` on `Masuk dengan Kode Email`.
- `apps/web-app/src/routes/daftar/page.tsx` — added `items-end` to Step 2's `grid-cols-2` contact row so inputs stay bottom-aligned when `Nama kontak jemput` wraps on `320 px`.
- `e2e/auth-stage.spec.ts` — updated phone-only `app.` centering assertion in the DEC-333 test (see §6).
- `docs/visual/concepts/mobile-auth-2026-12-27.md` — this concept note.

---

## 8. Screenshot Index (`/tmp/mobile-auth-concept/`)

All screenshots are stored outside git in `/tmp/mobile-auth-concept/`.

### Before (baseline on `origin/main` head `bd74c46e`)
- `before/masuk-390x844.png`, `before/masuk-360x640.png`
- `before/masuk-kode-390x844.png`, `before/masuk-kode-360x640.png`
- `before/daftar-step1-390x844.png`, `before/daftar-step1-360x640.png`
- `before/daftar-step2-390x844.png`, `before/daftar-step2-360x640.png`
- `before/daftar-step3-390x844.png`, `before/daftar-step3-360x640.png`

### Benchmarks (`ui-audit teardown`, `360/768/1440` + `facts.json`)
- `benchmarks/app.mengantar.com-login/`
- `benchmarks/app.mengantar.com-register/`
- `benchmarks/dashboard.biteship.com-login/`
- `benchmarks/dashboard.majoo.id/`
- `benchmarks/dashboard.xendit.co-login/`
- `benchmarks/dashboard.xendit.co-register/`
- `benchmarks/dashboard.midtrans.com-login/`
- `benchmarks/www.kasirpintar.co.id-register/`
- `benchmarks/app.kledo.com-login/`

### After — `390x844` states
- Empty: `after/masuk-empty-390x844.png`, `after/masuk-kode-empty-390x844.png`, `after/daftar-step1-empty-390x844.png`, `after/daftar-step2-empty-390x844.png`, `after/daftar-step3-empty-390x844.png`
- Filled: `after/masuk-filled-390x844.png`, `after/masuk-kode-filled-390x844.png`, `after/daftar-step1-filled-390x844.png`, `after/daftar-step2-filled-390x844.png`, `after/daftar-step3-filled-390x844.png`
- Error (one field error): `after/masuk-error-390x844.png`, `after/masuk-kode-error-390x844.png`, `after/daftar-step1-error-390x844.png`, `after/daftar-step2-error-390x844.png`, `after/daftar-step3-error-390x844.png`
- Visible `65 px` Turnstile challenge slot (stubbed): `after/masuk-turnstile-390x844.png`, `after/masuk-kode-turnstile-390x844.png`, `after/daftar-step3-turnstile-390x844.png`

### After — Keyboard approximation (`390x500`), compact phone (`360x640`), narrow (`320x568`)
- `390x500`: `after/masuk-keyboard-390x500.png`, `after/masuk-kode-keyboard-390x500.png`, `after/daftar-step1-keyboard-390x500.png`, `after/daftar-step2-keyboard-390x500.png`, `after/daftar-step3-keyboard-390x500.png`
- `360x640`: `after/masuk-360x640.png`, `after/masuk-kode-360x640.png`, `after/daftar-step1-360x640.png`, `after/daftar-step2-360x640.png`, `after/daftar-step3-360x640.png`
- `320x568`: `after/masuk-320x568.png`, `after/daftar-step2-320x568.png` (measured `overflowX: 0` on all 5 views)

### After — Desktop untouched proof (`1440x900`)
- `after/masuk-desktop-1440x900.png`, `after/masuk-kode-desktop-1440x900.png`, `after/daftar-step1-desktop-1440x900.png`, `after/daftar-step2-desktop-1440x900.png`, `after/daftar-step3-desktop-1440x900.png`

---

## 9. Verification & What Is Not Verified

- **Automated checks:** See commit/run report (`pnpm typecheck`, `pnpm lint`, Playwright `auth-stage`, `auth-code`, `onboarding` on `phone-390` and `desktop-1280`).
- **Visual acceptance verdict:** **UNVERIFIED** — rendered captures were inspected by the builder only; final visual sign-off belongs to the owner.
- **Not verified:**
  - Real physical iOS Safari / Android Chrome virtual keyboard resize behavior (`390x500` viewport only approximates keyboard height).
  - Real live Cloudflare Turnstile widget rendering (a `65 px` stub was used, matching `e2e/auth-stage.spec.ts`).
  - `iphone-webkit` Playwright project (only `phone-390` and `desktop-1280` were requested).
  - Secondary auth pages sharing `AuthCard` (`/lupa-sandi`, `/atur-sandi`, `/undangan`, `/daftar/status`) were not separately screenshotted on `390x844` (though `/lupa-sandi` is covered by `e2e/auth-stage.spec.ts`).
  - `Syarat & Ketentuan` and `Kebijakan Privasi Mengantar` inline links inside Step 2's consent paragraph remain prose-height links (pre-existing behavior; unchanged by this concept).
  - `app.kiriminaja.com/login` and `account.mekari.com/users/sign_in` returned HTTP 403 during teardown; `dashboard.mokapos.com/login` failed DNS resolution; `dashboard.majoo.id/login` returned 404; `partner.komerce.id/login` rendered blank.
