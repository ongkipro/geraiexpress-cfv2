import { useEffect, useMemo, useState, type FormEvent } from "react"
import { geraiHost } from "../../lib/gerai-host"
import { useParams } from "@tanstack/react-router"
import { ArrowLeftIcon, CheckIcon, ClockIcon, Grid3x3Icon, LayersIcon, InfoIcon } from "lucide-react"
import { toast } from "@shared/components/ui/sonner"
import { CourierLogo } from "@shared/components/admin/courier-logo"
import { DataTableShell, type Column } from "@shared/components/admin/data-table"
import { LinkButton } from "@shared/components/admin/link-button"
import { ErrorState, LoadingState, MetricCard, MetricGrid, PageHeader, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@shared/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { Textarea } from "@shared/components/ui/textarea"
import { DiscountBadge, formatDate, RecheckButton, ReloadFailed, TARIK_HINT } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { api, ApiError } from "../../lib/api"
import { useApi } from "../../lib/use-api"
import { stepUp, takeDraft } from "../../lib/step-up"
import { applyText, bpsText, readingNotes, recheckText, syncText, WORK_CAUSES, type DiscountCause } from "../../lib/discount"

interface PartnerSchedule {
  masterDiscountBps: number
  extraPromoBps: number
  extraPromoNote: string | null
  platformMarginBps: number
  targetGeraiBps: number
}

interface RuleItem {
  service_code: string
  courier_code: string
  display_name: string
  service_class: "regular" | "cargo"
  assigned_bps: number
  verification_state: "belum_diterapkan" | "sesuai" | "selisih"
  observed_bps: number | null
  flat_discount_idr?: number | null
  is_offered?: number | null
  observed_at: number | null
  cause: DiscountCause | null
  band: { defaultBps: number; minBps: number; maxBps: number }
  schedule: PartnerSchedule | null
}

interface Data {
  tenant: { id: string; name: string; slug: string; status: string }
  applySlaMinutes: number
  items: RuleItem[]
}

export function TarifGeraiPage() {
  const { tenantId } = useParams({ strict: false }) as { tenantId: string }
  const { data, error, loading, reload } = useApi<Data>(`/tarif/gerai/${encodeURIComponent(tenantId)}`)
  const [editing, setEditing] = useState<RuleItem | null>(null)
  const [draft, setDraft] = useState<RuleDraft | null>(null)
  // Back from a TOTP step-up: the same rule opens again with the typed figure and reason, not yet saved.
  useEffect(() => {
    if (!data) return
    queueMicrotask(() => {
      const d = takeDraft(ruleDraftKey(data.tenant.id))
      const rule = data.items.find((x) => x.service_code === d?.service)
      if (!d || !rule) return
      setDraft({ disc: d.disc ?? "", reason: d.reason ?? "" })
      setEditing(rule)
    })
  }, [data])

  const summary = useMemo(() => {
    const items = data?.items ?? []
    const sesuai = items.filter((r) => r.cause === null).length
    const perlu = items.filter((r) => r.cause !== null && WORK_CAUSES.includes(r.cause)).length
    return { total: items.length, sesuai, perlu, lain: items.length - sesuai - perlu }
  }, [data])

  if (loading) return <div className="flex flex-col gap-4"><PageHeader title="Diskon Gerai" /><LoadingState /></div>
  if (!data) return <div className="flex flex-col gap-4"><PageHeader title="Diskon Gerai" /><ErrorState message={error ?? "Gerai tidak ditemukan."} onRetry={reload} /></div>

  const cols: Array<Column<RuleItem>> = [
    {
      key: "svc",
      header: "Layanan",
      cell: (r) => (
        <div className="flex items-center gap-2.5">
          <CourierLogo code={r.courier_code} name={r.display_name} decorative />
          <div className="min-w-0">
            <div className="font-medium text-slate-950">{r.display_name}</div>
            <div className="text-xs text-muted-foreground tabular-nums">Batas {bpsText(r.band.minBps)}–{bpsText(r.band.maxBps)}</div>
            {r.schedule && r.service_class !== "cargo" ? <div className="text-xs text-muted-foreground tabular-nums @[56rem]:hidden">Master {bpsText(r.schedule.masterDiscountBps)}{r.schedule.extraPromoBps > 0 ? <span className="ml-1 text-primary">+{bpsText(r.schedule.extraPromoBps)}*</span> : null}</div> : null}
          </div>
        </div>
      ),
    },
    {
      key: "master",
      header: "Diskon Mengantar",
      align: "right",
      wide: true,
      cell: (r) =>
        r.service_class === "cargo" ? (
          <span className="text-xs text-muted-foreground">Ikut Mengantar</span>
        ) : r.schedule ? (
          <span className="text-muted-foreground">
            {bpsText(r.schedule.masterDiscountBps)}
            {r.schedule.extraPromoBps > 0 ? <span className="ml-1 text-xs text-primary">+{bpsText(r.schedule.extraPromoBps)}*</span> : null}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "assigned",
      header: "Diskon Gerai",
      align: "right",
      cell: (r) => <><span className="font-semibold text-slate-950">{bpsText(r.assigned_bps)}</span><span className="block text-xs whitespace-normal text-muted-foreground @[56rem]:hidden">Terbaca {bpsText(r.observed_bps)}{readingNotes(r).map((t) => <span key={t} className="block">{t}</span>)}{r.observed_at ? <span className="block">Dibaca {formatDate(r.observed_at)}</span> : null}</span></>,
    },
    {
      key: "margin",
      header: "Est. Margin",
      align: "right",
      cell: (r) => {
        if (r.service_class === "cargo" || !r.schedule) return <span className="text-muted-foreground">—</span>
        const spread = r.schedule.masterDiscountBps - r.assigned_bps
        const tone = spread < 0 ? "danger" : spread < r.schedule.platformMarginBps ? "warn" : "safe"
        return <StatusBadge tone={tone}>{bpsText(spread)}</StatusBadge>
      },
    },
    {
      key: "observed",
      header: "Terbaca",
      align: "right",
      wrap: true,
      wide: true,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{bpsText(r.observed_bps)}</span>
          {readingNotes(r).map((t) => <span key={t} className="text-xs text-muted-foreground">{t}</span>)}
          {r.observed_at ? <span className="text-xs text-muted-foreground">Dibaca {formatDate(r.observed_at)}</span> : null}
        </div>
      ),
    },
    {
      key: "state",
      header: "Status",
      cell: (r) => <DiscountBadge rule={r} className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal" />,
    },
    {
      key: "act",
      header: "Aksi",
      align: "right",
      cell: (r) => (
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(r)}>
          Ubah
        </Button>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader
        title={`Diskon · ${data.tenant.name}`}
        description={`${geraiHost(data.tenant.slug)} · Mengantar biasanya menerapkan perubahan dalam ${data.applySlaMinutes} menit.`}
      >
        <LinkButton variant="outline" to="/tarif" search={{} as never}>
          <ArrowLeftIcon aria-hidden /> Semua Gerai
        </LinkButton>
        <RecheckButton
          label="Verifikasi Ulang"
          busyLabel="Memverifikasi…"
          path="/tarif/verifikasi-ulang"
          body={{ tenantId: data.tenant.id }}
          onDone={reload}
          done={(d) => recheckText(d as Parameters<typeof recheckText>[0])}
        />
        <ReasonAction
          label="Pakai Aturan Diskon"
          confirmLabel="Terapkan ke Gerai Ini"
          variant="outline"
          path={`/tarif/gerai/${data.tenant.id}/terapkan-standar`}
          onDone={reload}
          done={(d) => applyText(d as Parameters<typeof applyText>[0])}
          target={data.tenant.name}
          hint="Diskon tiap layanan disamakan dengan Aturan Diskon ekspedisinya. Layanan Cargo yang sudah terbaca di bawah batas tetap memakai angka Mengantar. Layanan yang berubah menunggu diterapkan Mengantar."
        />
        <ReasonAction
          label="Tarik dari Mengantar"
          confirmLabel="Tarik & Terapkan"
          variant="outline"
          path={`/tarif/gerai/${data.tenant.id}/tarik-mengantar`}
          onDone={reload}
          done={(d) => syncText(d as Parameters<typeof syncText>[0])}
          target={data.tenant.name}
          hint={TARIK_HINT}
        />
      </PageHeader>
      <ReloadFailed error={error} onRetry={reload} />

      <div className="@container">
        <MetricGrid>
          <MetricCard icon={LayersIcon} label="Total layanan" value={summary.total} />
          <MetricCard icon={CheckIcon} tone="safe" label="Sesuai Mengantar" value={summary.sesuai} />
          <MetricCard icon={ClockIcon} label="Perlu ditindaklanjuti" value={summary.perlu} tone={summary.perlu > 0 ? "warn" : undefined} />
          <MetricCard icon={InfoIcon} label="Tidak perlu tindakan" value={summary.lain} footer="Promo ekstra, akun sendiri, menunggu cek" />
        </MetricGrid>
      </div>

      <SectionCard
        icon={Grid3x3Icon} title="Diskon per Layanan"
        description="Est. Margin = Diskon Mengantar − Diskon Gerai, belum termasuk promo ekstra (*). Layanan Cargo mengikuti diskon yang diberikan Mengantar."
        flush
      >
        <DataTableShell
          bare
          caption={`Aturan diskon ${data.tenant.name}`}
          columns={cols}
          rows={data.items}
          rowKey={(r) => r.service_code}
          mobile={(r) => {
            const spread = r.service_class === "regular" && r.schedule ? r.schedule.masterDiscountBps - r.assigned_bps : null
            const spreadTone = spread === null ? "muted" : spread < 0 ? "danger" : spread < (r.schedule?.platformMarginBps ?? 500) ? "warn" : "safe"
            return (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CourierLogo code={r.courier_code} name={r.display_name} decorative />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-950">{r.display_name}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">Batas {bpsText(r.band.minBps)}–{bpsText(r.band.maxBps)}</div>
                    </div>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditing(r)}>
                    Ubah
                  </Button>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs tabular-nums">
                  <div>
                    <div className="text-muted-foreground">Diskon Gerai</div>
                    <div className="font-semibold text-slate-950">{bpsText(r.assigned_bps)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Est. Margin</div>
                    <div className="mt-0.5">{spread !== null ? <StatusBadge tone={spreadTone}>{bpsText(spread)}</StatusBadge> : "—"}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Terbaca</div>
                    <div className="font-medium">{bpsText(r.observed_bps)}</div>
                  </div>
                </div>
                {readingNotes(r).map((t) => <p key={t} className="text-xs text-muted-foreground tabular-nums">{t}</p>)}
                {r.observed_at ? <p className="text-xs text-muted-foreground tabular-nums">Dibaca {formatDate(r.observed_at)}</p> : null}
                <div className="flex items-center justify-between text-xs">
                  <DiscountBadge rule={r} />
                  {r.service_class === "cargo" ? (
                    <span className="text-muted-foreground">Ikut Mengantar</span>
                  ) : r.schedule ? (
                    <span className="text-muted-foreground tabular-nums">
                      Diskon Mengantar {bpsText(r.schedule.masterDiscountBps)}
                      {r.schedule.extraPromoBps > 0 ? <span className="ml-1 text-primary">+{bpsText(r.schedule.extraPromoBps)}*</span> : null}
                    </span>
                  ) : null}
                </div>
              </div>
            )
          }}
        />
      </SectionCard>

      {editing ? (
        <EditRuleDialog
          tenantId={data.tenant.id}
          rule={editing}
          draft={draft}
          onClose={() => {
            setEditing(null)
            setDraft(null)
          }}
          onSaved={() => {
            setEditing(null)
            setDraft(null)
            reload()
          }}
        />
      ) : null}
    </div>
  )
}

interface RuleDraft { disc: string; reason: string }
const ruleDraftKey = (tenantId: string) => `tarif-rule|${tenantId}`

function EditRuleDialog({ tenantId, rule, draft, onClose, onSaved }: { tenantId: string; rule: RuleItem; draft: RuleDraft | null; onClose: () => void; onSaved: () => void }) {
  const [disc, setDisc] = useState(draft?.disc ?? String(rule.assigned_bps / 100))
  const [reason, setReason] = useState(draft?.reason ?? "")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const parseBps = (s: string) => {
    const t = s.trim().replace(",", ".")
    return t === "" ? Number.NaN : Math.round(Number(t) * 100)
  }
  const parsedDiscBps = parseBps(disc)
  const marginPreview = rule.service_class === "regular" && rule.schedule && Number.isFinite(parsedDiscBps) ? rule.schedule.masterDiscountBps - parsedDiscBps : null
  const marginBannerTone =
    marginPreview === null
      ? "border-slate-200 bg-slate-50 text-slate-700"
      : marginPreview < 0
        ? "border-danger/30 bg-danger-bg text-danger"
        : marginPreview < (rule.schedule?.platformMarginBps ?? 500)
          ? "border-warn/30 bg-warn-bg text-warn"
          : "border-slate-200 bg-slate-50 text-slate-700"

  async function submit(e: FormEvent) {
    e.preventDefault()
    const assignedBps = parseBps(disc)
    if (!Number.isFinite(assignedBps)) {
      setErr("Isi diskon gerai dengan angka persentase yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/gerai/${tenantId}/${rule.service_code}`, {
        body: {
          assignedBps,
          reason,
        },
      })
      toast.success(`Aturan ${rule.display_name} tersimpan.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") {
        stepUp(window.location.pathname, { key: ruleDraftKey(tenantId), values: { service: rule.service_code, disc, reason } })
        return
      }
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan aturan.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ubah Diskon — {rule.display_name}</DialogTitle>
          <DialogDescription>
            Batas aktif: {bpsText(rule.band.minBps)}–{bpsText(rule.band.maxBps)}. Mengubah diskon mereset status ke Belum diterapkan sampai tim Mengantar menerapkannya.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {draft ? <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">Perubahan ini <strong>belum tersimpan</strong>. Periksa kembali, lalu tekan Simpan.</p> : null}
          <Field>
            <FieldLabel htmlFor="rule-disc">Diskon gerai (%)</FieldLabel>
            <Input id="rule-disc" inputMode="decimal" value={disc} onChange={(e) => setDisc(e.target.value)} className="tabular-nums" />
            <FieldDescription>
              Batas diskon: {bpsText(rule.band.minBps)}–{bpsText(rule.band.maxBps)}
              {rule.service_class === "cargo" ? " · Layanan Cargo umumnya mengikuti diskon aktual Mengantar (5%–20%)." : ""}
            </FieldDescription>
          </Field>
          {rule.service_class === "regular" && rule.schedule ? (
            <div className={`rounded-lg border px-3 py-2 text-xs tabular-nums ${marginBannerTone}`}>
              Diskon Mengantar <strong>{bpsText(rule.schedule.masterDiscountBps)}</strong> − Diskon Gerai <strong>{Number.isFinite(parsedDiscBps) ? bpsText(parsedDiscBps) : "—"}</strong> = Est. Margin{" "}
              <strong className={marginPreview !== null && marginPreview < 0 ? "text-danger" : marginPreview !== null && marginPreview < rule.schedule.platformMarginBps ? "text-warn" : "text-safe"}>
                {marginPreview !== null ? bpsText(marginPreview) : "—"}
              </strong>
            </div>
          ) : null}
          <Field>
            <FieldLabel htmlFor="rule-reason">Alasan (min. 5 karakter, dicatat di log audit)</FieldLabel>
            <Textarea id="rule-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Contoh: Penyesuaian diskon sesuai tier volume gerai" />
          </Field>
          {err ? <FieldError>{err}</FieldError> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Batal</Button>
            <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
