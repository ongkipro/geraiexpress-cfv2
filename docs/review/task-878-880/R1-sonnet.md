# TASK-878, TASK-880: review round 1 by Claude Sonnet (2027-01-01)

Range `a95e3996..976266da`, read-only, packets only; for the parts built with Gemini.

## Public site routes

**No P0, P1 or provable P2 defect found in this packet.** One minor defect is certain; the other items depend on code outside the packet.

All findings are in `apps/worker/src/minisite/index.ts`; line numbers are approximate, worked out from the hunk headers.

**Confirmed**

1. **P3, `:168-173`: `aria-label` on plain `<div>`s** (`<div class="addr-card" aria-label="Alamat gerai">`, `<div class="loket-sw" aria-label="Pilihan layanan loket">`).
   - **Scenario:** ARIA does not allow naming a generic element, so screen readers commonly ignore these labels. The address card and the switcher are then announced without a name.
   - **Fix:** add `role="group"` to both, or use `<section>` and `<nav>`.

**NEEDS-CHECK (verify before release; not counted as defects)**

2. **P2 if it fails, `:340` and `:357`: booking now requires an explicit `true`.** The test changed from `booking === false` to `booking !== true`.
   - **Scenario:** an existing gerai never saved `booking` and the situs parser leaves it `undefined`. Its "Kirim dari Rumah" closes after deploy, and a POST gets 403.
   - **Check:** the parser default and the DEC for this change. If it should stay on, default it to `true` in the parser or backfill it.

3. **P2 if it fails, `:681`: `robots.txt` no longer blocks `/kirim/`.**
   - **Scenario:** `kirimCard`'s unchanged `shell(...)` call does not set noindex. The production QR card, which shows an INV, then returns `x-robots-tag: all`.
   - **Check:** assert `noindex` on a 200 `/kirim/:slug` response.

4. **Structured data against visible content.** `/ongkir` no longer shows the FAQ, services, packing prices or photos.
   - **Scenario:** `page()` in `html.ts` builds JSON-LD (such as `FAQPage`) from `s.outlet` on every tab. `/ongkir` would then declare content that visitors cannot see.
   - **Fix if so:** emit those blocks only on the `beranda` tab.

5. **P3, beranda "Cara kirim": `howIcons` has exactly three entries.**
   - **Scenario:** if `SITUS_STEPS` has more than three steps, the fourth renders the literal text `undefined`.
   - **Fix if so:** use `howIcons[i] ?? ""`.

6. **P3, `:686`: `<image:loc>` is not XML-escaped.**
   - **Scenario:** if `safePhotoPath` can return a path containing `&`, the whole sitemap becomes invalid.
   - **Fix:** wrap the URL in `e(...)`.

**Not verified:** the packet does not include `html.ts`, `loket.js`, the domain `situs` module or any tests. I could not check their escaping, autocomplete behaviour or assertions.

VERDICT: APPROVE

## Page renderer, lines 1–101

**Coverage gap:** the packet stops at line 101. It has imports, interfaces and CSS strings, but no rendering code. **HTML, attribute, JSON-LD and preset-colour CSS escaping, and the handling of missing optional data, were not reviewed.** Nothing below clears them. Send the other half before treating the renderer as reviewed.

## Findings

### 1. P2: long unbroken gerai text is cut off on phones
`html.ts:80` and `html.ts:97`: `body{…overflow-x:clip}`, while `h1`, `.tagline`, `.about-copy p`, `.faq-item p` and `.notice p` have no `overflow-wrap`.

- **Scenario:** a notice or about text contains a pasted URL, or the gerai name is one long word, on a 360 px phone. `.notice p` is a flex item and `.pcopy` is a grid item, and neither has `min-width:0`. The text widens its container, and `clip` leaves the overflow impossible to scroll to. In `.phero`, the widened column can also push the address card and buttons off screen.
- **Smallest fix:** add `h1,.tagline,.about-copy p,.faq-item p,.notice p{overflow-wrap:anywhere}` and `.pcopy{min-width:0}`.
- **NEEDS-CHECK:** length limits or validation may reduce how likely this is.

### 2. P2: text fields lose their focus indicator in forced-colors mode
`html.ts:85`: `…:focus-visible{--ff:#fff;--fd:var(--ac);--fe:var(--ac);outline:0;box-shadow:0 0 0 3px …}`

- **Scenario:** a Windows High Contrast user tabs through the `/kirim` or `/ongkir` form. The box shadow is removed and the outline is explicitly off. The forced border colour is the same focused or not, so only the caret shows where focus is. The `forced-colors` block on this line covers only `.seg`.
- **Smallest fix:** replace `outline:0` with `outline:2px solid transparent`.

### 3. P2: the phone menu cannot scroll on short screens
`html.ts:80`: `.mnav{display:none;position:fixed;…top:calc(var(--hdr-b,72px) + 8px)…}` has no `max-height` or `overflow`.

- **Scenario:** on a landscape phone about 360 px high, six 50 px rows plus the header offset come to about 390 px. The last item, possibly WhatsApp or Lokasi, is below the screen, and scrolling the page does not move a fixed menu.
- **Smallest fix:** add `max-height:calc(100dvh - var(--hdr-b,72px) - 16px);overflow-y:auto`.
- **NEEDS-CHECK:** the number of menu items is set in the markup, which is not in the packet.

### 4. P3: the location link is under 44 px on phones
`html.ts:82`: `.from-line a{text-decoration:none;font-weight:500;white-space:nowrap}`

- **Scenario:** this link shows below 960 px with a 14 px font and no minimum height, so its tap target is about 20 px high.
- **Smallest fix:** `.from-line a{display:inline-flex;align-items:center;min-height:44px}`. Keep the existing `display:none` at 960 px and up after it.
- **NEEDS-CHECK:** this applies if the link is a standalone action rather than part of a sentence.

### 5. P3: `.hdr-dir` is hidden at every width
`html.ts:80`: `.hdr-dir{display:none!important;…}`, with no media query in the packet that shows it again.

- **Scenario:** at 960 px and up, `.from-line a` (line 82) and `.bbar` are hidden too. If `.hdr-dir` was meant to be the desktop directions link, desktop visitors have no shortcut to directions.
- **Smallest fix:** show `.hdr-dir` in the 960 px media query, or delete the dead rule and its markup.
- **NEEDS-CHECK:** the markup or a CSS string in the other half may settle this.

VERDICT: CHANGES REQUIRED

## Page renderer, lines 102–408

**Result: no P0 or P1 defects.** I found two P2 issues, two P3 issues and one item that needs checking. I reviewed only the packet (lines 102–408) and ran nothing. All references are to `apps/worker/src/minisite/html.ts`.

### P2: BreadcrumbList gives every non-`ongkir` subpage the name "Kirim dari Rumah"
- **Where:** line 299, `s.tab === "ongkir" ? "Cek Ongkir" : "Kirim dari Rumah"`.
- **Failing scenario:** an indexable `/lacak` (not `noindex`, `noShare` or masked) publishes a breadcrumb named "Kirim dari Rumah" that points to `/lacak`. A non-root `beranda` page would get the same wrong name.
- **NEEDS-CHECK:** whether any such caller leaves `noindex` and `noShare` unset.
- **Smallest fix:** take the label from `TABS.find(([id]) => id === s.tab)?.[2]`.

### P2: JSON-LD `hasMap` skips the maps-link validation
- **Where:** line 276, `map = o.situs.mapsLink ?? mapUrl(o)`. The visible page (lines 197–199 and 331–332) passes the same value through `mapsLink()`.
- **Failing scenario:** a stored value that `mapsLink()` rejects, such as a legacy non-Google URL, is hidden on the page but published to search engines as the gerai's map. A stored `""` also blocks the pin or address fallback, because `??` does not skip empty strings, so `hasMap` disappears.
- **Smallest fix:** `const map = mapUrl(o)`. It already prefers the validated saved link.

### P3: shopfront SVG text falls below the 12 px floor on phones
- **Where:** lines 132–138. The `viewBox` is 480 wide, with text at 10 units (BUKA/TUTUP), 10.5 units (area) and as low as 12 units (name).
- **Failing scenario:** if the SVG renders about 360 px wide, these become about 7.5, 7.9 and 9 px. The `aria-label` also omits the area and the open state.
- **NEEDS-CHECK:** the rendered width, and whether the area and open state also appear as normal text.
- **Smallest fix:** if they appear nowhere else, show them as HTML text outside the SVG.

### P3: closed dates and hours go into HTML unescaped
- **Where:** lines 243 and 260. `formatShortDate` returns a malformed input unchanged, and line 260 inserts it without `e()`. Times at lines 256 and 340 are also unescaped.
- **Failing scenario:** a malformed `closedDates` entry such as `<img src=x onerror=…>` sorts after `t.date`, passes the filter at line 251 and renders as markup.
- **NEEDS-CHECK:** if both write and read paths strictly enforce `YYYY-MM-DD` and `HH:MM`, this is only defence in depth. If either path does not, treat it as P1 (stored XSS).
- **Smallest fix:** `off.map((d) => e(formatShortDate(d)))`.

### NEEDS-CHECK: masked tracking page still links to the gerai home
- **Where:** lines 325 and 359–360 and the brand link at line 379. A masked page keeps links to `/` and `/ongkir`.
- **Failing scenario:** a dropship recipient taps "Beranda" and sees the gerai's name and address, although the masking is meant to remove every gerai trace (lines 314 and 378–379).
- **What to check:** whether the spec allows these links. If not, drop the navigation and brand link when `masked` is true.

The other points in scope looked correct in the code shown. Gerai text in HTML and attributes goes through `e()`, and JSON-LD escapes `<`. Theme CSS comes only from the preset palette. The escaping conclusion assumes `e()` also escapes quotes; its definition is outside the packet.

VERDICT: APPROVE

## Browser script and settings form

**CHANGES REQUIRED.** I found no P0 or P1 defects and no DOM injection. The P2 defects are in `loket.js`: two result races, stacking error messages and an inaccessible area autocomplete. This is a static review of the packet only; nothing was run.

All line numbers refer to `apps/web-app/public/situs/loket.js`.

### P2

**1. A tariff for the old destination or weight shows as current (lines 171–199)**
- **Scenario:** The visitor presses Hitung Ongkir for destination A, then picks destination B or taps "5 kg" while the request is still running.
- With no earlier rates, `ms()` returns early at line 172. With earlier rates, it marks them stale.
- The response for A then runs `delete rb.dataset.stale`, resets the button and renders A's prices with no stale note. The form now shows B.
- **Fix:** Add a revision counter that `ms()` increments before its early return. Capture it on submit, and if it changed, call `ms()` again after rendering the response.

**2. Cek Resi has no guard against out-of-order responses (lines 240–249)**
- **Scenario:** The visitor searches resi A, corrects it to B and presses Enter while A is still loading. A's response arrives last and replaces B's result, although the input shows B.
- The same happens with A's error or masked redirect.
- **Fix:** Use an `AbortController` as `ldO` does, pass its signal to `fetch`, and ignore `AbortError`.

**3. Rincian errors stack up and survive success (lines 224 and 227)**
- **Scenario:** The visitor enters a wrong code twice. `ip.after(...)` adds a link, the next `replaceWith` replaces only the form, and a second link is added.
- After a network error, `uf.after(...)` adds an alert and a link each time. They stay on screen after a later successful unlock.
- The `catch` path also never calls `xTs(uf)`, so a retry can resend a Turnstile token the server has already used.
- **Fix:** Keep the error nodes in one container that you clear at the start of each submit. Call `xTs(uf)` in `catch`.

**4. Screen readers cannot follow the area autocomplete (lines 23, 26, 35–38)**
- `ls` is a `listbox`, but its children are plain `li > button` elements with no `option` role.
- The input has no `aria-controls` or `aria-activedescendant`.
- **Scenario:** A screen reader user presses ArrowDown. Only the CSS class `hl` changes, so nothing is announced, and Enter selects an area the user never heard.
- **Fix:** Give each button an `id`, `role="option"` and `tabIndex=-1`, and each `li` `role="presentation"`. In `mk()`, set `aria-selected` and the input's `aria-activedescendant`, and clear it in `hd()`. Add `aria-controls` on the input.

### P3

**5. The suggestion list reopens after it was dismissed (lines 25, 29–43, 51)**
- **Scenario:** The visitor types and then presses Escape or taps outside during the debounce or fetch. `hd()` does not cancel either one, so the list opens again.
- Clicking an older option during the debounce has the same effect.
- Tabbing out of the field also leaves the list open.
- **Fix:** Run `clearTimeout(tm); gn++` on Escape, outside tap and selection. Close the list on `focusout` when focus leaves both the input and the list.

**6. "Salin Alamat" can report a false success (lines 88–91)**
- **Scenario:** In a webview without `navigator.clipboard`, the optional chain skips both the write and the `catch` fallback. The button still says "Tersalin".
- **Fix:** Run the textarea fallback when `clipboard` is missing, and show "Tersalin" only after a copy succeeds.

### Settings form
I found no defect that loses edits. The collapsed FAQ fields keep their values in `situs.faq`, and fields with errors are forced open.

**NEEDS-CHECK:** that `about` is accepted and saved by the domain schema and API, which are not in this packet.

VERDICT: CHANGES REQUIRED

## Settings preview

**CHANGES REQUIRED.** I reviewed only the attached diff. All paths below are `apps/web-app/src/routes/pengaturan/mini-site/preview.tsx`, and line numbers are approximate, counted from the hunk headers.

## Findings

**1. P1: the sample buttons are 32 px on phones** (~:291 city, ~:313 weight)
- **Evidence:** both use `"min-h-8 rounded-full px-2.5 text-xs …"`.
- **Scenario:** on a phone, the "Surabaya/Jakarta/Bandung" and "1/2/3/5 kg" targets are 32 px. The minimum is 44 px.
- **Fix:** use `min-h-11 md:min-h-8`, as the other buttons here do.

**2. P2: "Petunjuk Arah" shows when there is no address** (~:262–266)
- **Evidence:** the block is gated on `street || areaParts.sub || areaParts.city || whatsapp`, and the directions pill inside it has no condition of its own.
- **Scenario:** a gerai has a WhatsApp number but no street or area. The preview shows a full-width "Petunjuk Arah" with no address. The lower "Lokasi" block gates the same pill on `where`, so the preview contradicts itself.
- **Fix:** `{where ? <span …>Petunjuk Arah</span> : null}`.

**3. P2: incomplete tab semantics** (~:208–229)
- **Evidence:** the switch uses `role="tablist"` and `role="tab"`, with no `tabpanel`, `aria-controls` or arrow-key handling.
- **Scenario:** a screen reader announces "tab, 1 of 3", but arrow keys do nothing and no panel is linked to the tab.
- **Fix:** use `role="group"` with `aria-pressed`, like the page switcher above it.

**4. P2, NEEDS-CHECK: today's hours can contradict each other on a holiday** (`todayText` ~:119, and the "Lokasi & Jam Buka" block)
- **Evidence:** `todayText` checks `situs.closedDates.includes(local.date)`. The lower line checks only `todayHours`.
- **Scenario:** if `todayHours` (defined outside the diff) ignores closed dates, a holiday shows "Hari ini: Tutup" at the top and "Jumat: 08.00–17.00" below.
- **Fix:** apply the same closed-date check to both lines.

**5. P2, NEEDS-CHECK: hidden couriers may still be named** (`sampleRates`, `aboutText`)
- **Evidence:** both use `couriers` without checking `situs.showCouriers`.
- **Scenario:** the owner turns the courier list off, but the "Cek Ongkir" sample still lists the courier names. `aboutText` may too, unless `situsAbout` filters them.
- **Fix:** match what the public site does, and use the A/B/C placeholders when couriers are hidden.

**6. P2, NEEDS-CHECK: the packing image may not exist on the admin host**
- **Evidence:** `<img src="/situs/packing-640.webp">`.
- **Scenario:** if that file is served only by the public gerai site, the settings preview shows a broken image.
- **Fix:** confirm the web-app serves it, and add `loading="lazy"` because it sits far down the scroll area.

**7. P3: the preview replaces real couriers when there are only one or two**
- **Evidence:** `couriers.length >= 3 ? … : ["Ekspedisi A", "Ekspedisi B", "Ekspedisi C"]`.
- **Scenario:** a gerai with only JNE and J&T sees three made-up couriers.
- **Fix:** use the real names whenever `couriers.length > 0`.

**8. P3: the illustration text is smaller than 12 px** (`ShopfrontIllustration`)
- **Evidence:** the SVG uses a 480-wide `viewBox` with font sizes from 10 to 16.
- **Scenario:** at about 300 px wide, "BUKA" renders at about 6 px and a long gerai name at about 7.5 px.
- **Fix:** enlarge the in-SVG text and shorten the clamp, or leave these labels out of the drawing.

I found no unsafe links, since the preview renders its link-like items as plain spans. The diff has no test changes, so nothing in it covers these conditions.

VERDICT: CHANGES REQUIRED
