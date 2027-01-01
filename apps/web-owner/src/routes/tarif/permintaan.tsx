import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { CheckIcon, ChevronDownIcon, CircleCheckIcon, CopyIcon, EyeOffIcon, InboxIcon, PlugZapIcon, SearchIcon, SendIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react"
import { CourierLogo } from "@shared/components/admin/courier-logo"
import { LinkButton } from "@shared/components/admin/link-button"
import { EmptyState, ErrorState, FilterChip, LoadingState, MetricCard, MetricGrid, SectionCard } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Checkbox } from "@shared/components/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@shared/components/ui/collapsible"
import { Input } from "@shared/components/ui/input"
import { toast } from "@shared/components/ui/sonner"
import { Textarea } from "@shared/components/ui/textarea"
import { DiscountBadge, formatDate, RecheckButton, ReloadFailed } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { askable, CAUSE_TILE, gapText, groupRows, inFilter, keyOf, leftOutText, recheckText, REQUEST_MAX, requestRows, requestText, searchRows, stillAskable, type CauseCounts, type ReqFilter, type ReqGroup, type ReqRow } from "../../lib/discount"
import { takeDraft, type Values } from "../../lib/step-up"
import { useApi } from "../../lib/use-api"
import { useSearchWords } from "../../lib/use-search-words"

interface Data {
  items: ReqRow[]
  total: number
  counts: CauseCounts
  work: number
}

const nf = new Intl.NumberFormat("id-ID")
const DRAFT_KEY = "permintaan-diskon"
type View = "gerai" | "layanan"

const recheckDone = (d: unknown) => recheckText(d as Parameters<typeof recheckText>[0])

/** `Permintaan ke Mengantar`: every open discount with its reason, grouped, and the one message to Mengantar. */
export function RequestList() {
  const { data, error, loading, reload } = useApi<Data>("/tarif/permintaan")
  const { sebab, tampil, q: words } = useSearch({ strict: false }) as { sebab?: ReqFilter; tampil?: "layanan"; q?: string }
  const filter: ReqFilter = sebab ?? "semua"
  const view: View = tampil ?? "gerai"
  const navigate = useNavigate()
  // Kept per filter and cleared by a search: an action never reaches a picked row that is not on screen.
  const [picked, setPicked] = useState<{ on: ReqFilter; keys: ReadonlySet<string> }>({ on: filter, keys: new Set() })
  const selected = picked.on === filter ? picked.keys : NONE
  const setSelected = (keys: ReadonlySet<string>) => setPicked({ on: filter, keys })
  const [q, setQ] = useSearchWords(words, (w) => void navigate({ to: "/tarif", search: { tab: "permintaan", sebab, tampil, q: w }, replace: true, resetScroll: false }))
  const [preparing, setPreparing] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  // Typed before the TOTP step-up; the dialog of the restored rows takes it once, no later set of rows gets it.
  const typed = useRef<Values | null>(null)
  const takeTyped = useCallback(() => {
    const d = typed.current
    typed.current = null
    return d
  }, [])

  // Back from the TOTP step-up: the same rows are picked again and the panel is open. Only IDs were kept. When none of
  // them can be asked for any more the panel stays closed: with nothing picked it would hold every unsent row.
  useEffect(() => {
    if (!data) return
    queueMicrotask(() => {
      const d = takeDraft(DRAFT_KEY)
      if (!d) return
      const keys = stillAskable(data.items, d.ids ?? "", filter === "terkirim")
      if (keys.size === 0) {
        toast.warning("Diskon yang tadi disiapkan sudah berubah, jadi belum ada yang ditandai. Periksa lagi daftarnya.")
        return
      }
      setPicked({ on: filter, keys })
      typed.current = d
      setPreparing(true)
    })
  }, [data, filter])

  const items = useMemo(() => data?.items ?? [], [data])
  // The search narrows the request too, not only the list.
  const found = useMemo(() => searchRows(items, q), [items, q])
  const groups = useMemo(() => groupRows(found.filter((r) => inFilter(r, filter)), view), [found, filter, view])

  // The panel opens above the list, out of view once the operator scrolled down to it.
  function openPanel() {
    flushSync(() => setPreparing(true))
    const el = panel.current
    el?.scrollIntoView({ block: "start" })
    const first = el?.querySelector("textarea") ?? el?.querySelector("button")
    first?.focus({ preventScroll: true })
  }
  /** The focused button leaves with the panel: back to the one that opened it. */
  function closePanel() {
    flushSync(() => setPreparing(false))
    opener.current?.focus()
  }

  if (loading) return <LoadingState />
  if (!data) return <ErrorState message={error ?? "Gagal memuat daftar permintaan."} onRetry={reload} />

  const resend = filter === "terkirim"
  const selectable = (r: ReqRow) => askable(r, resend)
  const go = (next: { sebab?: ReqFilter; tampil?: "layanan" }) => void navigate({ to: "/tarif", search: { tab: "permintaan", sebab, tampil, q: q.trim() || undefined, ...next }, replace: true, resetScroll: false })
  const toggle = (rows: ReqRow[], on: boolean) => {
    const n = new Set(selected)
    for (const r of rows.filter(selectable)) {
      if (on) n.add(keyOf(r))
      else n.delete(keyOf(r))
    }
    setSelected(n)
  }
  const sent = items.filter((r) => inFilter(r, "terkirim")).length
  const other = data.counts.promo_ekstra + data.counts.akun_sendiri + data.counts.menunggu_cek
  const chips: Array<[ReqFilter, string, number]> = [
    ["semua", "Perlu ditindaklanjuti", data.work],
    ["terkirim", "Sudah dikirim, belum berubah", sent],
    ["lainnya", "Tidak perlu tindakan", other],
  ]
  const tiles = [
    { cause: "lebih_rendah", icon: TrendingDownIcon },
    { cause: "belum_terbaca", icon: EyeOffIcon },
    { cause: "lebih_tinggi", icon: TrendingUpIcon },
    { cause: "belum_terhubung", icon: PlugZapIcon },
  ] as const
  const active = filter in CAUSE_TILE ? CAUSE_TILE[filter as keyof typeof CAUSE_TILE] : chips.find((c) => c[0] === filter)![1]

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <ReloadFailed error={error} onRetry={reload} />
      <div className="@container">
        <MetricGrid>
          {tiles.map(({ cause, icon }) => (
            <MetricCard key={cause} icon={icon} label={CAUSE_TILE[cause]} value={nf.format(data.counts[cause])} tone={data.counts[cause] ? "warn" : undefined} to={`/tarif?tab=permintaan&sebab=${cause}${tampil ? `&tampil=${tampil}` : ""}`} />
          ))}
        </MetricGrid>
      </div>

      {preparing ? (
        <div ref={panel} className="scroll-mt-[max(calc(var(--shell-top)+1.5rem),var(--sticky-offset,0px))]">
          <RequestPanel
            // Another set of rows is another message.
            key={`${filter}|${q}|${[...selected].join(",")}`}
            items={found}
            picked={selected}
            resend={resend}
            takeTyped={takeTyped}
            onClose={closePanel}
            onMarked={() => {
              setSelected(new Set())
              closePanel()
              reload()
            }}
          />
        </div>
      ) : null}

      <SectionCard
        icon={InboxIcon}
        title={active}
        description="Diskon yang belum sama dengan yang terbaca di Mengantar, beserta sebabnya."
        action={
          // Stays on screen while the panel is open: pressed further down the list, it brings the panel back into view.
          <Button ref={opener} type="button" variant={preparing ? "outline" : "default"} onClick={openPanel}>
            <SendIcon aria-hidden /> {resend ? "Kirim lagi" : "Siapkan Permintaan"}{selected.size > 0 ? ` (${nf.format(selected.size)})` : ""}
          </Button>
        }
        flush
      >
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 md:px-5">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kelompok permintaan">
            {chips.map(([id, label, n]) => {
              const on = filter === id
              return (
                <FilterChip key={id} active={on} onClick={() => go({ sebab: id === "semua" ? undefined : id })}>
                  {label} <span className="tabular-nums">{nf.format(n)}</span>
                </FilterChip>
              )
            })}
          </div>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-xs">
              <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => { setQ(e.target.value); setSelected(new Set()) }} placeholder="Cari gerai atau ekspedisi…" className="pl-9" aria-label="Cari permintaan" />
            </div>
            <div className="flex items-center gap-1.5" role="group" aria-label="Kelompokkan">
              {([["gerai", "Per gerai"], ["layanan", "Per layanan"]] as const).map(([id, label]) => {
                const on = view === id
                return (
                  <FilterChip key={id} active={on} onClick={() => go({ tampil: id === "layanan" ? "layanan" : undefined })}>
                    {label}
                  </FilterChip>
                )
              })}
            </div>
          </div>
        </div>
        {groups.length === 0 ? (
          q ? (
            <EmptyState
              icon={SearchIcon}
              tone="primary"
              title="Tidak ada diskon di kelompok ini."
              body="Ubah kata kunci atau pilih kelompok lain."
              action={<Button type="button" variant="outline" size="sm" onClick={() => { setQ(""); setSelected(new Set()) }}>Hapus Pencarian</Button>}
            />
          ) : filter !== "semua" ? (
            <EmptyState
              icon={InboxIcon}
              tone="primary"
              title="Tidak ada diskon di kelompok ini."
              body="Pilih kelompok lain untuk melihat diskon lainnya."
              action={<Button type="button" variant="outline" size="sm" onClick={() => go({ sebab: undefined })}>Lihat perlu ditindaklanjuti</Button>}
            />
          ) : (
            <EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada diskon di kelompok ini." body="Pilih kelompok lain untuk melihat diskon lainnya." />
          )
        ) : (
          <ul aria-label={active} className="flex flex-col gap-3 p-3 md:gap-0 md:divide-y md:divide-slate-100 md:p-0">
            {groups.map((g) => (
              <Group key={g.key} group={g} view={view} selected={selected} selectable={selectable} onToggle={toggle} onReload={reload} />
            ))}
          </ul>
        )}
        {data.items.length < data.total ? <p className="border-t border-slate-100 px-4 py-3 text-sm text-muted-foreground tabular-nums md:px-5">Menampilkan {nf.format(data.items.length)} dari {nf.format(data.total)}</p> : null}
      </SectionCard>
    </div>
  )
}

const NONE: ReadonlySet<string> = new Set()

function Group({ group, view, selected, selectable, onToggle, onReload }: { group: ReqGroup; view: View; selected: ReadonlySet<string>; selectable: (r: ReqRow) => boolean; onToggle: (rows: ReqRow[], on: boolean) => void; onReload: () => void }) {
  const first = group.rows[0]!
  const name = view === "gerai" ? first.tenant_name : first.display_name
  const can = group.rows.filter(selectable)
  const on = can.filter((r) => selected.has(keyOf(r))).length
  const n = group.rows.length
  return (
    <li className="bg-white max-md:rounded-xl max-md:border max-md:border-slate-200">
      <Collapsible>
        <div className="flex items-center gap-1 px-1 md:px-3">
          {/* The 20 px box sits in a 44 px label so a thumb can hit it (AGENTS.md §3.6). */}
          <label className="flex size-11 shrink-0 items-center justify-center">
            <Checkbox aria-label={`Pilih semua di ${name}`} checked={can.length > 0 && on === can.length} indeterminate={on > 0 && on < can.length} disabled={can.length === 0} onCheckedChange={(v) => onToggle(can, v === true)} />
          </label>
          <CollapsibleTrigger className="group/trigger flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-md py-2 pr-3 text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            {view === "layanan" ? <CourierLogo code={first.courier_code} name={first.display_name} decorative /> : null}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm font-medium text-slate-950">{name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {nf.format(n)} {view === "gerai" ? "layanan" : "gerai"} · {gapText(group.rows)}
              </span>
            </span>
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground group-data-[panel-open]/trigger:rotate-180" />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          {view === "gerai" ? (
            <div className="flex flex-wrap gap-2 px-4 pb-2 md:px-14">
              <Actions rows={group.rows} onReload={onReload} />
            </div>
          ) : null}
          <ul aria-label={`Rincian ${name}`} className="flex flex-col divide-y divide-slate-100 border-t border-slate-100">
            {group.rows.map((r) => {
              const label = view === "gerai" ? r.display_name : r.tenant_name
              return (
                <li key={keyOf(r)} className="flex items-start gap-1 px-1 py-1.5 md:items-center md:px-3">
                  <label className="flex size-11 shrink-0 items-center justify-center">
                    {selectable(r) ? <Checkbox aria-label={`Pilih ${r.tenant_name} ${r.display_name}`} checked={selected.has(keyOf(r))} onCheckedChange={(v) => onToggle([r], v === true)} /> : null}
                  </label>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-1.5 pr-3 md:flex-row md:items-center md:gap-4">
                    <div className="min-w-0 md:flex-1">
                      <div className="truncate text-sm font-medium text-slate-950">{label}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {gapText([r])}
                        {r.observed_at ? ` · Dibaca ${formatDate(r.observed_at)}` : ""}
                        {r.request_sent_at ? ` · Dikirim ${formatDate(r.request_sent_at)}` : ""}
                      </div>
                    </div>
                    <span className="self-start md:self-center"><DiscountBadge rule={r} /></span>
                    {view === "layanan" ? <span className="flex flex-wrap gap-2 empty:hidden"><Actions rows={[r]} onReload={onReload} /></span> : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

/** What the operator does next about these rows of ONE gerai. A lower discount is picked for the request instead. */
function Actions({ rows, onReload }: { rows: ReqRow[]; onReload: () => void }) {
  const { tenant_id: tenantId, slug } = rows[0]!
  const has = (...causes: string[]) => rows.some((r) => causes.includes(r.cause))
  return (
    <>
      {has("belum_terbaca") ? <RecheckButton size="sm" label="Verifikasi Ulang" busyLabel="Memverifikasi…" path="/tarif/verifikasi-ulang" body={{ tenantId }} onDone={onReload} done={recheckDone} /> : null}
      {has("belum_terhubung") ? <LinkButton size="sm" variant="outline" to="/gerai/$slug" params={{ slug } as never}>Detail Gerai</LinkButton> : null}
      {has("lebih_tinggi", "akun_sendiri") ? <LinkButton size="sm" variant="outline" to="/tarif/$tenantId" params={{ tenantId } as never}>Atur Diskon</LinkButton> : null}
    </>
  )
}

/** `Siapkan Permintaan`: the message, ready to copy, and the mark that it was sent (recent TOTP + reason). */
function RequestPanel({ items, picked, resend, takeTyped, onClose, onMarked }: { items: ReqRow[]; picked: ReadonlySet<string>; resend: boolean; takeTyped: () => Values | null; onClose: () => void; onMarked: () => void }) {
  const rows = requestRows(items, picked, resend)
  const text = requestText(rows)
  const left = leftOutText(items)
  const box = useRef<HTMLTextAreaElement>(null)
  const [copy, setCopy] = useState<"idle" | "done" | "refused">("idle")
  async function onCopy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopy("done")
    } catch {
      // No clipboard (permission, old browser): the text stays on screen, already selected.
      setCopy("refused")
      box.current?.focus()
      box.current?.select()
    }
  }
  const sellers = new Set(rows.map((r) => r.tenant_id)).size
  return (
    <SectionCard
      icon={SendIcon}
      id="siapkan-permintaan"
      title={resend ? "Kirim lagi ke Mengantar" : "Siapkan Permintaan"}
      description={rows.length ? `${nf.format(rows.length)} diskon di ${nf.format(sellers)} gerai${rows.length === REQUEST_MAX ? `. Satu permintaan memuat paling banyak ${REQUEST_MAX} diskon.` : ""}` : undefined}
      action={<Button type="button" variant="outline" size="sm" className="max-md:min-h-11" onClick={onClose}>Tutup</Button>}
    >
      <div className="flex flex-col gap-3">
        {rows.length === 0 ? (
          <p role="status" className="text-sm">Tidak ada diskon yang perlu diminta.</p>
        ) : (
          <>
            {/* The shared Textarea grows with its text: capped, so the buttons below stay in reach of a long request. */}
            <Textarea ref={box} readOnly value={text} rows={Math.min(14, text.split("\n").length)} aria-label="Isi permintaan untuk Mengantar" className="max-h-80 tabular-nums" />
            {copy === "refused" ? <p role="alert" className="text-sm text-danger">Tidak bisa menyalin otomatis. Blok teks lalu salin.</p> : null}
          </>
        )}
        {left ? <p className="text-sm text-muted-foreground tabular-nums">{left}</p> : null}
        {rows.length ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="max-md:min-h-11" onClick={() => void onCopy()}>
              {copy === "done" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />} {copy === "done" ? "Tersalin" : "Salin"}
            </Button>
            <ReasonAction
              label="Tandai Sudah Dikirim"
              confirmLabel="Tandai sekarang"
              target={`${nf.format(rows.length)} diskon di ${nf.format(sellers)} gerai`}
              hint="Tandai setelah pesannya terkirim ke Mengantar. Tanggal kirim tampil di setiap baris."
              path="/tarif/permintaan/tandai"
              extra={{ keys: rows.map((r) => ({ tenantId: r.tenant_id, serviceCode: r.service_code })), resend }}
              draft={{ key: DRAFT_KEY, values: { ids: rows.map(keyOf).join(",") }, take: takeTyped }}
              silent
              onDone={(d) => {
                const r = d as { marked: number; skipped: number }
                const said = `${nf.format(r.marked)} diskon ditandai sudah dikirim${r.skipped ? `, ${nf.format(r.skipped)} dilewati karena baru saja berubah` : ""}.`
                if (r.marked) toast.success(said)
                else toast.warning(said)
                onMarked()
              }}
            />
          </div>
        ) : null}
      </div>
    </SectionCard>
  )
}
