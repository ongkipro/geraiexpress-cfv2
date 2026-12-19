# 04 — `Tiket` inbox UX benchmark (TASK-745)

Read 2026-12-19. Question: which interaction patterns of mature ticket/claim inboxes improve the `Tiket` page
(spec 04 §4, visual 06 §5) for 35–55+ counter operators, within DEC-275's limits: headers mirrored in the tenant
object, at most one upstream walk per 5 minutes, no browser polling, minimal UI.

Sources were read from official help centres and design-system docs; rows marked *(snippet)* rest on search
snippets because the page refused automated fetches, *(third-party)* on non-vendor pages. chamjo (mobile app
screen library, 32 screen types, no desktop admin screens) was used for the local mobile patterns.

## 1. Sources

| Group | Product and page | Observed |
|---|---|---|
| Inbox | Linear — [Inbox](https://linear.app/docs/inbox), [Triage](https://linear.app/docs/triage) | Priority tab by default, unread first, badge configurable, snooze |
| Inbox | Intercom — [Inbox sorting](https://www.intercom.com/help/en/articles/6989006-inbox-sorting), [Inbox](https://www.intercom.com/help/en/articles/6258745-the-next-gen-inbox-explained) | "Waiting since" sort, oldest wait first; row opens a preview pane; composer keeps its draft |
| Inbox | Help Scout — [Folders](https://docs.helpscout.com/article/1429-about-default-folder-views-in-help-scout), [Shortcuts](https://docs.helpscout.com/article/419-keyboard-shortcuts) | Counts only active conversations; Drafts folder; saved replies; `Cmd+Enter` send |
| Inbox | Zendesk — [Views](https://support.zendesk.com/hc/en-us/articles/4408829483930-Accessing-your-views-of-tickets), [Auto-refresh](https://support.zendesk.com/hc/en-us/articles/11033239544602-Announcing-automatically-refreshing-views), drafts *(snippet)* | Views refresh every minute (2026); unsent replies persist across tickets |
| Inbox | Freshdesk — [Views](https://support.freshdesk.com/en/support/solutions/articles/37559-understand-ticket-views), canned responses *(snippet)* | Overdue views and SLA flags; canned responses Insert vs Replace with placeholders |
| Inbox | Front, HubSpot Help Desk, Jira Service Management, GitHub notifications, Gmail | Templates on shortcuts; Table/Split/Board layouts; SLA clock per row; filtered inbox; opt-in keyboard |
| Design system | Shopify Polaris — IndexFilters, IndexTable (GitHub source) | At most 2–3 promoted filters; paginate past 50; skeleton on first load; purposeful empty state |
| Design system | Carbon data table, Microsoft list/details, MOJ timeline and filter | Skeletons not spinners; stacked below ~640 px; byline per event; only the filters users need |
| Local / SEA | Shopee [return request](https://help.shopee.ph/portal/4/article/81230), Tokopedia Pusat Resolusi *(snippet)*, Lazada *(third-party)*, TikTok Shop *(third-party)* | Seller must act within about 2 days or the platform decides; the decision and the deadline lead the case page |
| Local / SEA | Biteship support ticket *(snippet)*, [KiriminAja claims](https://help.kiriminaja.com/article/memahami-klaim-dan-asuransi-di-kiriminaja?embed=true) | 3 statuses (Active / In Process / Completed); per-courier claim windows; a rejected claim goes to a new ticket |
| chamjo | Talenta inbox (61094), Stockbit support chat (60588), Alfagift order history (60379), Uber help (59902) | "Need my approval" tab apart from FYI; the chat says the expected reply time and asks for a photo; help entry inside the transaction; issue type before free text |

Not found publicly: a Mengantar help-centre ticket UI, Shipper.id, Lincah; Shopee Indonesia Seller Centre pages; an
official TikTok Shop deadline.

## 2. Pattern decisions

| Pattern | Decision | Where it stands |
|---|---|---|
| Default queue = needs my reply; badge counts only that | Adopt | Already built (`perlu_dibalas` default tab, `badges.tiket`) |
| Oldest wait first in that queue | **Adopt — new** | Was `updated_at DESC` for every tab |
| Unread dot until opened | Adopt | Already built (`seen_at`) |
| Freshness line + manual refresh instead of auto-refresh | Adopt | Already built (`Diperbarui …`, `Perbarui`, 409 `retryAt`) |
| Re-read the list when the operator comes back to the tab | **Adopt — new** | Global `refetchOnWindowFocus: false`; the list gets it with a 5-minute stale time (mirror read; the server gate still decides any upstream call) |
| Split pane desktop, route per ticket on phones | Adopt | Already built (≥ 1024 px split; `/tiket/:id`) |
| ≤ 2 filters, one search, pagination, skeleton, empty states | Adopt | Already built (type filter, `q`, 20 per page, skeletons, per-tab empty copy) |
| Reply draft survives navigation | **Adopt — new** | Per ticket in `sessionStorage` (cleared with the tab, on a shared counter PC); cleared on a confirmed send |
| Saved replies, Insert only | **Adopt — new** | A fixed Indonesian set in code; inserting never replaces the draft; no per-gerai editor until asked |
| Honest send states, never auto-resend | Adopt | Already built (`Mengirim…`, toast, `Balasan belum pasti terkirim — periksa percakapan`) |
| Claim deadline countdown on ticket rows | **Reject for `Tiket`** | The deadline is for *submitting* a claim; once the ticket exists it no longer drives an action, and the list endpoint carries no deadline. `Lewat batas waktu` stays in the header; the countdown belongs to `Kendala & Klaim` (spec 04 §3 item 2) |
| Auto-refresh, sockets, presence, assignment, snooze, bulk actions, user-built views, layout switchers, AI drafts, undo send, keyboard chords | Reject | Breaks DEC-275 or has no job at 1–3 operators per gerai; undo send would hold a non-idempotent reply |

## 3. Deltas taken into TASK-745

1. `perlu_dibalas` sorts by `last_reply_at ASC` (longest wait first); other tabs stay `updated_at DESC`.
2. The list query refetches on window focus once its data is older than 5 minutes.
3. The reply composer keeps an unsent draft per ticket in `sessionStorage`.
4. `Template` button in the composer: a short fixed set of Indonesian replies, inserted at the cursor.

Each is client-only or one `ORDER BY`; none adds an upstream call, a table or a dependency.
