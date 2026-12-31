import { useCallback, useEffect, useState } from "react"
import { DEFAULT_SITUS, situsFaq, situsServices, type Situs, type SitusFacts } from "@gx/domain/situs"
import { ExternalLinkIcon, EyeIcon, EyeOffIcon, GlobeIcon } from "lucide-react"
import { AnchorButton, LinkButton } from "../../../components/admin/link-button"
import { CalloutAlert, CopyField, SectionCard, StatusBadge, type StatusTone } from "../../../components/admin/page"
import { Button } from "../../../components/ui/button"
import { api, ApiError } from "../../../lib/api"
import { focusFirstInvalid } from "../../../lib/focus-invalid"
import { ErrorState, LoadingState } from "../../../shell/states"
import { useWorkspace } from "../../../shell/workspace"
import { Notice, readSettingsCache, SaveBar, saveFailed, saveOk, SettingsLayout, writeSettingsCache, type SettingsView } from "../index/shared"
import { AddDomain, DOMAIN_STATE, DomainStatus, QrPoster, type Domain, type DomainView } from "./domain-sections"
import { SitusPreview, type PreviewCourier } from "./preview"
import { BookingSection, InfoFaqSection, JamLokasiSection, LayananSection, SosialSection, TampilanSection, type BlockedNumber, type SitusPhoto } from "./situs-sections"

// Pengaturan › Situs Gerai (DEC-387, visual 08 §2.3): live phone preview, site content, booking rules, QR poster, and
// custom domains. Domain and situs load independently so one failing (or pre-merge) never blocks the other.
type SitusView = { situs: Situs; photos: SitusPhoto[]; packing: Array<{ name: string; priceIdr: number }>; hasQris: boolean; blocked: BlockedNumber[] }

const completeness = (s: Situs, facts: SitusFacts) =>
  [
    Boolean(s.tagline),
    s.photos.length > 0,
    s.hours !== null,
    s.cutoff !== null,
    Boolean(s.landmark || s.mapsLink),
    situsServices(s, facts).length > 0,
    situsFaq(s, facts).length > 0,
    Boolean(s.instagram || s.tiktok),
  ].filter(Boolean).length

export function MiniSitePage() {
  const w = useWorkspace()
  const domainKey = `custom-domain:${w.tenant.id}`
  const situsKey = `situs:${w.tenant.id}`

  const [dv, setDv] = useState<DomainView | null>(() => readSettingsCache<DomainView>(domainKey))
  const [dErr, setDErr] = useState<string | null>(null)
  const [dMsg, setDMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [dFields, setDFields] = useState<Record<string, string>>({})
  const [dPending, setDPending] = useState(false)

  const [sv, setSv] = useState<SitusView | null>(() => readSettingsCache<SitusView>(situsKey))
  const [form, setForm] = useState<Situs | null>(() => readSettingsCache<SitusView>(situsKey)?.situs ?? null)
  const [sErr, setSErr] = useState<string | null>(null)
  const [sFields, setSFields] = useState<Record<string, string>>({})
  const [sPending, setSPending] = useState(false)
  const [photos, setPhotos] = useState<SitusPhoto[]>(() => readSettingsCache<SitusView>(situsKey)?.photos ?? [])
  const [unblocking, setUnblocking] = useState<string | null>(null)
  const [unblockErr, setUnblockErr] = useState<string | null>(null)

  const [profile, setProfile] = useState<SettingsView["profile"]>(() => readSettingsCache<SettingsView>(`settings:${w.tenant.id}`)?.profile ?? null)
  const [couriers, setCouriers] = useState<Array<PreviewCourier & { cod: boolean; kargo: boolean }>>([])
  const [showPreview, setShowPreview] = useState(false)

  const loadDomain = useCallback(() => {
    api<DomainView>("/custom-domain")
      .then((x) => {
        writeSettingsCache(domainKey, x)
        setDErr(null)
        setDv(x)
      })
      .catch((e) => {
        if (!readSettingsCache<DomainView>(domainKey)) setDErr(e instanceof ApiError ? e.body.message : "Data situs gerai tidak dapat dimuat.")
      })
  }, [domainKey])

  const loadSitus = useCallback(() => {
    api<SitusView>("/settings/situs")
      .then((x) => {
        writeSettingsCache(situsKey, x)
        setSErr(null)
        setSv(x)
        setPhotos((prev) => {
          const map = new Map(prev.map((p) => [p.id, p]))
          for (const p of x.photos) map.set(p.id, p)
          return [...map.values()]
        })
        setForm((prev) => prev ?? x.situs)
      })
      .catch((e) => {
        if (!readSettingsCache<SitusView>(situsKey)) {
          setSErr(e instanceof ApiError ? e.body.message : "Pengaturan isi situs belum dapat dimuat.")
        }
      })
  }, [situsKey])

  useEffect(() => {
    loadDomain()
    loadSitus()
    api<SettingsView>("/settings").then((s) => setProfile(s.profile)).catch(() => undefined)
    api<{ items: Array<{ courierCode: string; name: string; enabled: boolean; services: Array<{ serviceClass: string; cod: boolean }> }> }>("/settings/couriers")
      .then((c) => setCouriers(c.items.filter((i) => i.enabled).map((i) => ({ courierCode: i.courierCode, name: i.name, cod: i.services.some((s) => s.cod), kargo: i.services.some((s) => s.serviceClass === "cargo") }))))
      .catch(() => undefined)
  }, [loadDomain, loadSitus])

  useEffect(() => {
    if (Object.keys(sFields).length) focusFirstInvalid(document.querySelector("main"))
  }, [sFields])

  const patch = useCallback((p: Partial<Situs>) => setForm((prev) => (prev ? { ...prev, ...p } : prev)), [])

  async function saveSitus() {
    if (!form || sPending) return
    setSPending(true)
    setSFields({})
    try {
      const next = await api<SitusView>("/settings/situs", { body: form })
      writeSettingsCache(situsKey, next)
      setSv(next)
      setPhotos(next.photos)
      setForm(next.situs)
      saveOk("Perubahan situs tersimpan.")
    } catch (e) {
      saveFailed(e instanceof ApiError ? e.body.message : "Gagal menyimpan situs. Coba lagi.")
      if (e instanceof ApiError) setSFields(e.body.field_errors ?? {})
    } finally {
      setSPending(false)
    }
  }

  async function unblock(id: string) {
    if (unblocking) return
    setUnblocking(id)
    setUnblockErr(null)
    try {
      const next = await api<SitusView>("/settings/situs/unblock", { body: { id } })
      writeSettingsCache(situsKey, next)
      setSv(next)
      saveOk("Blokir nomor dibuka.")
    } catch (e) {
      setUnblockErr(e instanceof ApiError ? e.body.message : "Gagal membuka blokir. Coba lagi.")
    } finally {
      setUnblocking(null)
    }
  }

  /** Returns the error message (null on success) so a dialog can show it in place. */
  async function actDomain(path: string, body: unknown, ok: string, inline = false): Promise<string | null> {
    if (dPending) return null
    setDPending(true)
    setDFields({})
    try {
      const next = await api<DomainView>(path, { body })
      writeSettingsCache(domainKey, next)
      setDv(next)
      setDMsg({ tone: "safe", text: ok })
      return null
    } catch (e) {
      const text = e instanceof ApiError ? e.body.message : "Permintaan gagal. Coba lagi."
      if (e instanceof ApiError && e.body.field_errors) setDFields(e.body.field_errors)
      if (!inline) setDMsg({ tone: "danger", text })
      return text
    } finally {
      setDPending(false)
    }
  }

  const primary = dv?.domains.find((d) => d.role === "primary") ?? dv?.domains[0] ?? null
  const tone = (d: Domain): StatusTone => (d.state === "active" ? "safe" : d.state === "pending" ? "warn" : "danger")
  const dirty = form !== null && sv !== null && JSON.stringify(form) !== JSON.stringify(sv.situs)
  const facts: SitusFacts = { packing: Boolean(sv?.packing.length), qris: Boolean(sv?.hasQris), cod: couriers.some((c) => c.cod), kargo: couriers.some((c) => c.kargo) }
  const doneCount = completeness(form ?? DEFAULT_SITUS, facts)
  const previewNode = form ? (
    <SitusPreview
      situs={form}
      outletName={profile?.name || w.tenant.name}
      logoUrl={w.tenant.logoUrl ?? null}
      areaLabel={profile?.areaLabel ?? null}
      street={profile?.street ?? null}
      openingHours={profile?.openingHours ?? null}
      whatsapp={profile?.whatsapp ?? null}
      photos={photos}
      packing={sv?.packing ?? []}
      couriers={couriers}
      facts={facts}
    />
  ) : null

  return (
    <SettingsLayout
      title="Situs Gerai"
      description="Halaman cek ongkir, kirim dari rumah, dan lacak paket untuk pelanggan gerai Anda."
      actions={
        form ? (
          <Button type="button" variant="outline" className="xl:hidden" aria-expanded={showPreview} onClick={() => setShowPreview((v) => !v)}>
            {showPreview ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
            {showPreview ? "Tutup Contoh" : "Lihat Contoh"}
          </Button>
        ) : null
      }
    >
      {form ? (
        <div className="flex flex-col gap-1.5" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span>Kelengkapan situs</span>
            <span className="tabular-nums">{doneCount} dari 8 terisi</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
            <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${(doneCount / 8) * 100}%` }} />
          </div>
        </div>
      ) : null}

      {showPreview && previewNode ? <div className="xl:hidden">{previewNode}</div> : null}

      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_264px] xl:gap-4 2xl:grid-cols-[minmax(0,1fr)_312px] 2xl:gap-5">
        <div className="flex min-w-0 flex-col gap-4 md:gap-5">
          {dErr ? (
            <ErrorState message={dErr} onRetry={loadDomain} />
          ) : !dv ? (
            <LoadingState label="Memuat alamat situs gerai" rows={2} />
          ) : (
            <>
              <SectionCard icon={GlobeIcon} title="Alamat situs gerai" description="Alamat ini dicetak di struk dan kode QR.">
                <div className="flex flex-col gap-2">
                  <CopyField label="Alamat aktif" value={`https://${dv.primaryHost}`} action={<AnchorButton variant="outline" href={`https://${dv.primaryHost}`} target="_blank" rel="noreferrer">Buka Situs Gerai <ExternalLinkIcon aria-hidden /></AnchorButton>} />
                  {dv.primaryHost !== dv.platformHost ? <p className="text-xs text-muted-foreground">Alamat bawaan <span className="font-medium text-foreground">{dv.platformHost}</span> tetap bisa dipakai.</p> : null}
                </div>
              </SectionCard>
              <QrPoster outletName={w.tenant.name} host={dv.primaryHost} />
            </>
          )}

          {sErr ? (
            <CalloutAlert title="Pengaturan isi situs belum tersedia" action={<Button type="button" variant="outline" size="sm" onClick={loadSitus}>Coba Lagi</Button>}>
              {sErr}
            </CalloutAlert>
          ) : !form || !sv ? (
            <LoadingState label="Memuat isi situs gerai" rows={4} />
          ) : (
            <>
              <TampilanSection situs={form} fields={sFields} patch={patch} photos={photos} onPhotoAdded={(p) => setPhotos((prev) => [...prev.filter((x) => x.id !== p.id), p])} />
              <JamLokasiSection situs={form} fields={sFields} patch={patch} />
              <LayananSection situs={form} fields={sFields} patch={patch} packing={sv.packing} facts={facts} />
              <InfoFaqSection situs={form} fields={sFields} patch={patch} facts={facts} />
              <SosialSection situs={form} fields={sFields} patch={patch} />
              <BookingSection situs={form} patch={patch} blocked={sv.blocked} unblocking={unblocking} unblockErr={unblockErr} onUnblock={(id) => void unblock(id)} />
            </>
          )}

          {dv ? (
            <SectionCard
              icon={GlobeIcon}
              title="Domain Sendiri"
              description="Pakai domain toko Anda untuk situs gerai."
              action={primary ? <StatusBadge tone={tone(primary)}>{DOMAIN_STATE[primary.state]?.label ?? primary.state}</StatusBadge> : dv.pro ? null : <StatusBadge tone="muted">Paket Pro</StatusBadge>}
            >
              {/* A domain outlives the Pro switch: its owner can still see, repair and remove it. */}
              {primary ? (
                <DomainStatus
                  v={dv}
                  pending={dPending}
                  tone={tone}
                  onCheck={(method) => void actDomain("/custom-domain/check", method ? { method } : {}, method === "txt" ? "Verifikasi diganti ke TXT. Pasang record TXT di bawah." : "Pemeriksaan diulang.")}
                  onRemove={(confirm) => actDomain("/custom-domain/remove", { confirm }, "Domain dihapus. Situs gerai kembali memakai alamat bawaan.", true)}
                />
              ) : !dv.pro ? (
                <div className="flex flex-col items-start gap-3">
                  <p className="text-sm text-muted-foreground">Domain sendiri tersedia untuk gerai Pro. Hubungi tim GeraiExpress lewat menu Bantuan untuk mengaktifkan.</p>
                  <LinkButton variant="outline" size="sm" to="/bantuan">Buka Bantuan</LinkButton>
                </div>
              ) : (
                <AddDomain pending={dPending} hostnameError={dFields.hostname} onAdd={(hostname, rootChoice) => void actDomain("/custom-domain", { hostname, rootChoice }, "Domain didaftarkan. Pasang record DNS di bawah.")} />
              )}
            </SectionCard>
          ) : null}
          <Notice msg={dMsg} />
        </div>

        {previewNode ? (
          <aside aria-label="Contoh tampilan situs" className="hidden xl:sticky xl:top-5 xl:block">
            {previewNode}
          </aside>
        ) : null}
      </div>

      <SaveBar dirty={dirty} pending={sPending} onCancel={() => { setForm(sv?.situs ?? null); setSFields({}) }} onSave={() => void saveSitus()} />
    </SettingsLayout>
  )
}
