# 05 — Admin dashboard benchmark for the gerai workspace

Read 2026-12-19. This note asks which patterns from mature admin and back-office dashboards would make the gerai
workspace faster to act on, for counter operators aged 35–55+. The workspace covers Beranda, navigation, lists, detail
pages, create flows, states, mobile, and the owner/kasir roles. The proposals are bound by three limits:

- no browser polling and no sockets;
- per-tenant SQLite queries;
- about 350 KB of initial JS (gzip) and the desk scale of DEC-239.

The ticket inbox has its own note, `04-TIKET-INBOX-UX-BENCHMARK.md`.

## 1. Sources

Row status:
- **F** — page fetched and read.
- **S** — search snippet only, because the page refused automated fetches.
- **3P** — non-vendor source.

| Group | Source | St. | What matters here |
|---|---|---|---|
| Shipping | [KiriminAja Beranda](https://help.kiriminaja.com/article/panduan-beranda-dashboard-baru-kiriminaja?embed=true) | F | The home is a stack of status counters: COD/Reguler by status, `Paket Tidak Ada Update` 4–7 / 8–30 / >30 days, `Paket Perlu Tindakan`, `Klaim`, and `Tiket Bantuan`. Every counter opens its filtered list. The chart is hidden behind `Tampilkan Grafik` and uses the same data as the list. |
| Shipping | [KiriminAja Riwayat Paket](https://help.kiriminaja.com/article/panduan-riwayat-paket-reguler-di-dashboard-baru?embed=true) | F | Status tabs with counts. One search box takes OID, AWB, name or phone. Row actions depend on status. Bulk actions appear only where they apply (`Cetak Resi` on Belum di Ekspedisi). |
| Shipping | ShipStation [order statuses](https://help.shipstation.com/hc/en-us/articles/360025869712), [processing dashboard](https://help.shipstation.com/hc/en-us/articles/51350500661915-Order-Processing-Dashboard) | S | Opens on **Awaiting Shipment**. The dashboard is a daily snapshot, not live. |
| Shipping | Shippo, EasyPost, Biteship bulk upload | S | Bulk side panel. Search by tracking code. Date range capped at 32 days. A bulk file allows up to 1,000 rows. |
| Commerce | Shopify [Home](https://help.shopify.com/en/manual/shopify-admin/shopify-home), [admin](https://help.shopify.com/en/manual/shopify-admin/shopify-admin-overview), [order filters](https://help.shopify.com/en/manual/fulfillment/managing-orders/viewing-orders/filtering-orders), [index table](https://shopify.dev/docs/api/app-home/v2.1-rc/patterns/compositions/index-table), [app home](https://shopify.dev/docs/apps/design/user-experience/app-home-page), [performance](https://shopify.dev/docs/apps/best-practices/performance/admin) | F | Daily tasks with counts come first. Metrics appear only after the first sale (4 metrics, last 30 days). Setup guide has at most 5 steps. A bulk action shows a confirm with the count. Performance budget: LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms. |
| Payments / POS | Stripe [Dashboard](https://docs.stripe.com/dashboard/basics), [search](https://docs.stripe.com/dashboard/search); Square widgets ([community](https://community.squareup.com/t5/Product-Updates/New-The-Dashboard-home-page-now-has-widgets/ba-p/679368)) and cash drawer; Toast reporting | F / S | Searching an ID opens the object itself. Query state lives in the URL. Square's drawer shows expected vs actual cash, and seeing the expected figure is gated by a permission. Toast refreshes hourly and shows 4 metrics. |
| Local POS | majoo [dashboard](https://majoo.id/panduan-pengguna/detail/270), [roles](https://majoo.id/panduan-pengguna/detail/39), shift close; Qasir *(vendor blog)* | F / S | 7 KPIs, then a chart and top products. The default kasir role has no back office at all. Each custom role sets its own landing page (`pengaturan halaman awal`). Shift close shows system cash, actual cash and the difference. |
| Dev tools | Linear, Vercel ([nav 2026-02](https://vercel.com/changelog/dashboard-navigation-redesign-rollout)), Cloudflare ([nav 2026-10](https://developers.cloudflare.com/changelog/post/2026-10-12-unified-dashboard-navigation/)), Atlassian nav | F / S | ⌘K is offered next to a visible search, never instead of it. Vercel adds a bottom bar on phones. The top bar holds global actions only. |
| Guidance | [Carbon dashboards](https://carbondesignsystem.com/data-visualization/dashboards), [GitLab filtering](https://design.gitlab.com/patterns/filtering) and [empty states](https://design.gitlab.com/patterns/empty-states), MOJ, GOV.UK | F | The most important data gets the most contrast and space, top-left. Keep 3–5 visible filters. An empty search result offers no CTA. |
| Research | NN/g [data tables](https://www.nngroup.com/articles/data-tables/), [operational dashboards](https://www.nngroup.com/articles/dashboards-preattentive/), [older users](https://www.nngroup.com/articles/usability-for-senior-citizens/), [skeletons](https://nngroup.com/articles/skeleton-screens/) | F | Operational dashboards exist for time-sensitive action. Avoid donut, pie and gauge charts. Color is never the only cue. Older users fail on tiny text and on strict input formats. Show no loading indicator for waits under 1 s. |
| Template | [shadcn blocks `dashboard-01`](https://ui.shadcn.com/blocks) | F | The generic layout: KPI cards, then chart, then table. |
| chamjo | Talenta home 61021, BeeDoor 46619/46620, MyPertamina 53236 | — | 8 quick actions, with "perlu persetujuan" kept apart from announcements. An empty state with one action that opens a type chooser. A `Belum Terhubung — Hubungkan` strip at the top. |

**Not found publicly:** the Shopee Seller Centre `Yang Perlu Dilakukan` list, and the UIs of Mengantar, Moka, Pawoon, Olsera, Shipper, Lincah and Kirim.in.

## 2. What the workspace already does (verified in code, 2026-12-19)

- Per-role landing: the Kasir lands on `Tugas Loket Hari Ini`, which is task first. This matches majoo, Square and Qasir.
- The cashier never receives money fields from the server (AGENTS invariant 4).
- Owner Beranda has a `Perlu tindakan` list with six queues. Each row opens its filtered list, and the list says `Semua antrean beres` when empty.
- The chart loads lazily, and a reload dims the page with `Memperbarui…`.
- Search: ⌘K plus a visible field, ending in `Lacak “…” di Cek Resi`. The Kiriman list search takes INV, AWB, name or phone, with keyset pagination.
- Phone input accepts `+62 812-…`, `62…` and `812…` (`normalizePhone08`).

## 3. Gaps, ranked by value ÷ cost

| # | Proposal | Evidence | Cost | Conflicts with |
|---|---|---|---|---|
| 1 | Owner Beranda opens on `Perlu tindakan` at full width, above the money figures; on phones it is the first section, not below the chart | KiriminAja, Shopify Home, ShipStation default, NN/g operational, Carbon | Reorder existing JSX | **DEC-239** (the owner chose the 6-tile strip with `Perlu tindakan` beside the chart, after TokoPhi/AdsBook) |
| 2 | Add `Tiket perlu dibalas` (all roles) and `Klaim diproses` (owner) to `Perlu tindakan` and to the Kasir's tasks | KiriminAja Klaim/Tiket counters | SQL count on `mengantar_tickets` (already used for the badge) | — |
| 3 | Split `Tertahan > 48 jam` by age: 2–3 days, 4–7 days, over 7 days | KiriminAja 4–7/8–30/>30, ShipStation age buckets *(S)* | One `CASE` in the existing count, plus a URL param on Kendala | — |
| 4 | Rank the money figures: two large (`Tercatat dibayar`, `Belum dibayar`), the rest in a compact row; trend % only on volume | Carbon hierarchy, Shopify 4 metrics, Toast 4, NN/g | Layout only; same data | **DEC-239** (6 equal tiles) |
| 5 | Freshness on Beranda: `Diperbarui 14.05 WIB` and a re-read when coming back to the tab after 5 minutes | ShipStation snapshot, Toast hourly | Client only | — |
| 6 | An exact INV in ⌘K or the phone search opens `Detail Kiriman` directly instead of Cek Resi | Stripe ID jump | Client regex on the INV slug format, falling back to today's behavior | — |
| 7 | Chart behind `Tampilkan grafik` on phones | KiriminAja | Client only, and less JS on first paint | DEC-239 (desktop keeps the chart) |
| 8 | Empty search or filter results: no CTA, just `Ubah pencarian atau filter` | GitLab empty states | Copy | — |

### Rejected

- A grid of equal KPI cards with trend % on every tile as the first thing on screen (the `dashboard-01` composition).
- Donut, pie or gauge charts.
- Color as the only signal.
- User-arranged widgets (Stripe/Square).
- Vendor news or promotions on the home page.
- Live tiles, polling or "real-time" claims.
- AI search, or ⌘K as the only way to search.
- User-saved views.
- Edit-in-place in wide tables.
- Onboarding longer than 5 steps.
- Skeletons for loads under 1 s.

Native date inputs stay rejected (memory: shadcn Calendar only); quick period chips already exist in `PeriodFilter`.

## 4. Sketch — owner Beranda with proposals 1–5 and 7

Desktop (≥ 1280 px):

```
Beranda                                           Periode Hari ini · WIB · Diperbarui 14.05   [Hari ini ▾]
┌ Perlu tindakan ────────────────────────────────────────────────────────────────────────────────┐
│ ● Gagal diterbitkan                         2 › │ ● Tiket perlu dibalas                       3 › │
│ ● Menunggu saldo Mengantar                  1 › │ ● Klaim diproses                            2 › │
│ ● INV belum dibayar                         5 › │ ● Tidak bergerak 4–7 hari                   4 › │
│ ● Siap dijemput kurir                      12 › │ ● Tidak bergerak > 7 hari                   1 › │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Tercatat dibayar ─────────────┐┌ Belum dibayar ────────────────┐ Kiriman 48 paket ▲12%  · Saldo aman Rp 1,2 jt
│ Rp 3.450.000                  ││ Rp 420.000 · 5 INV            │ Estimasi Laba Rp 310 rb · Laba Kas Rp 275 rb
│ Tunai 2,1 jt · QRIS 1,3 jt    ││                               │
└───────────────────────────────┘└───────────────────────────────┘
┌ Grafik pengiriman ─────────────────────────────────────┐┌ Performa ekspedisi ────────────────────┐
│ …                                                      ││ …                                      │
```

Phone (390 px):

```
Beranda                         [Hari ini ▾]
Diperbarui 14.05 WIB
┌ Perlu tindakan ──────────────────────────┐
│ ● Gagal diterbitkan                   2 ›│
│ ● Tiket perlu dibalas                 3 ›│
│ ● Siap dijemput kurir                12 ›│
│   … (only queues with rows)              │
└──────────────────────────────────────────┘
Tercatat dibayar        Belum dibayar
Rp 3.450.000            Rp 420.000 · 5 INV
Kiriman 48 · Laba Kas Rp 275 rb   Lihat Keuangan ›
[ Tampilkan grafik ]
```

## 5. Owner decision needed

Proposals 1, 4 and 7 would change DEC-239, which the owner chose on 2026-11-17 after TokoPhi and AdsBook. The other
proposals (2, 3, 5, 6, 8) do not conflict with it and can be built under the current decision.

**Outcome (2026-12-19):** the owner chose to override DEC-239 and asked for one interactive workspace combining
monday.com, ClickUp and Mekari. Proposals 2, 3, 5 (row split), 6 and 8 shipped as TASK-749; the rest is DEC-276 and
`docs/visual/11-INTERACTIVE-WORKSPACE.md`.

## 6. monday.com, ClickUp 4.0 and Mekari — interaction patterns (read 2026-12-19)

Help-centre articles were read through each Zendesk Help Center's public JSON API (the HTML pages answer 403 to
fetchers); dates are each article's own update date.

| Product | Pattern | Source |
|---|---|---|
| monday | My Work: every assigned item in date buckets with counts (Past dates, Today, This week, Next week, Later, Without a date), capped at 1,000 items | support.monday.com/hc/en-us/articles/360019300579 (2026-12-18) |
| monday | Batch actions: checkbox or Shift-click selection, toolbar at the bottom with the count and ✕ | …/115005335049 (2026-12-06) |
| monday | Undo only for delete/archive/move for 1 minute; no undo for value changes | …/360011810600 (2026-12-06) |
| monday | Bell pop-over over the current page with All/Mentioned tabs; a separate update feed | …/360015535060, …/115005309885 |
| monday | Status labels: text + colour, an optional description shown with an "i" | …/360001269685 (2026-11-17) |
| monday | Ctrl/Cmd+K search, Esc closes the item page, Shift+? cheat sheet | …/115005339905 (2026-11-29) |
| ClickUp 4.0 | Permanent global navigation (Create, Home, Inbox, Search); pinned pages show unread counts | help.clickup.com/hc/en-us/articles/31142608907543, …/32057009861271 (2026-12) |
| ClickUp | Task detail as Full screen, Modal or a right Sidebar; the chosen layout is remembered | …/29665520762647 (2026-12-08) |
| ClickUp | Views named by purpose ("Due", "Urgent work"); List is always present | …/6310172583831 (2026-09-18) |
| ClickUp | Single-letter shortcuts exist but are off by default | …/6309030550167 (2026-12-07) |
| Talenta | Top bar: Quick action, Search, Inbox (needs my approval + notices), profile; home Shortcut row | help-center.talenta.co/hc/en-us/articles/41781114349721 (2025-08-14) |
| Talenta | Navigation moved to a grouped left sidebar with a published old → new mapping and a transition period | …/hc/id/articles/48565402458393 (2025-09-19) |
| Talenta Mobile | Bottom bar Home/Employees/Request/Inbox/Account; shortcut grid ending in "All apps" | …/hc/id/articles/11578076026009 (2026-02-20) |
| Jurnal | Global "+" create menu in the top bar; clickable summary amounts filter the list | help-center.jurnal.id/hc/id/articles/32188188787481, …/10199817700121 |
| Qontak One | Navigation follows role and package; unavailable modules hidden, not greyed | help-center.qontak.com/hc/en-us/articles/53173179449241 (2026-09-14) |
| Mekari Pixel | Floating bulk action at bottom centre; unified notification in the navbar | docs.mekari.design/patterns.html (details behind a live demo, not read) |

Not found: a ClickUp density toggle, Jurnal home widgets, Mekari Pixel pattern bodies, an Indonesian "Perlu tindakan"
label in Mekari products. Rejected for GeraiExpress (server load, JS weight, operator fit, or status owned by
Mengantar): Kanban drag-to-status, calendar/Gantt, dashboard and automation builders, customisable navigation/home,
real-time sync, cell-editable money, a second notification surface, English UI labels (Talenta mixes them; AGENTS §2).

## 7. Visual system follow-up (2026-12-19/20)

The owner asked to restyle both consoles "pakai volum admin" with the benchmark above, coloured in the brand blue.
Combined result:
- **volum-admin** (`~/Projects/volum-admin`, read and rendered 2026-12-19): inset shell, neutral zinc surfaces,
  segmented stat strip, borders without shadows, sentence-case heads → DEC-277.
- **monday.com / ClickUp** (§6): colour carries meaning on status and queues; **Mekari, Stripe, Shopify**: one brand
  action colour → DEC-278 brand-blue layer on neutral surfaces.
- **Talenta Mobile, MyPertamina** (chamjo, §1): a coloured hero, a shortcut grid and a short queue on the phone home →
  DEC-278 phone Beranda; the same hero and shortcut row on tablets → DEC-279.

