import { useCallback, useEffect, useRef, useState } from "react"
import { EyeOffIcon, StoreIcon } from "lucide-react"
import { FormAlert } from "../../../components/auth/auth-card"
import { PRESET_HELP, PRESET_LABEL, type MaskPreset } from "../../../components/masking/preset-picker"
import { Button } from "../../../components/ui/button"
import { api, ApiError } from "../../../lib/api"
import { ErrorState, LoadingState } from "../../../shell/states"
import { useWorkspace } from "../../../shell/workspace"
import { CalloutAlert, ChoiceGroup, SectionCard, ToggleRow } from "../../../components/admin/page"
import { clearSentDraft, readDraft, sameForm, useDraft } from "../index/draft"
import { readSettingsCache, SaveBar, saveFailed, saveOk, SettingsLayout, writeSettingsCache } from "../index/shared"

// Pengaturan › Label & Privasi (DEC-231, visual 08 §2.3): masking on/off, offered presets, default preset, mask
// recipient phone on COD by default. Disabled with an explanation when the Super Admin kill-switch is off.
interface Settings { platformEnabled: boolean; offered: boolean; presetsEnabled: MaskPreset[]; defaultPreset: MaskPreset; maskRecipientOnCod: boolean; dropshipperSync: boolean; dropshipperState: "ok" | "disabled" | null; dailyQuota: number | null }
const OPTIONAL: MaskPreset[] = ["dropship_toko", "privasi_penerima_cod", "full_nama_gerai"]

export function LabelPrivasiPage() {
  const w = useWorkspace()
  const cacheKey = `masking:${w.tenant.id}`
  const [{ saved, form }, setPair] = useState<{ saved: Settings | null; form: Settings | null }>(() => {
    const initial = readSettingsCache<Settings>(cacheKey)
    return { saved: initial, form: (initial && readDraft<Settings>(cacheKey)) ?? initial }
  })
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const gen = useRef(0)
  useDraft(cacheKey, saved, form)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<Settings>("/settings/masking")
      .then((s) => {
        if (mine !== gen.current) return
        writeSettingsCache(cacheKey, s)
        setError(null)
        setPair((prev) => ({
          saved: s,
          form: prev.form === null || JSON.stringify(prev.form) === JSON.stringify(prev.saved) ? s : prev.form,
        }))
      })
      .catch((e) => {
        if (mine !== gen.current) return
        if (!readSettingsCache<Settings>(cacheKey)) setError(e instanceof ApiError ? e.body.message : "Pengaturan tidak dapat dimuat.")
      })
  }, [cacheKey])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  if (error) return <SettingsLayout title="Label & Privasi"><ErrorState message={error} onRetry={load} /></SettingsLayout>
  if (!form || !saved) return <SettingsLayout title="Label & Privasi"><LoadingState label="Memuat pengaturan label" /></SettingsLayout>
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const locked = !form.platformEnabled
  const set = (p: Partial<Settings>) => setPair((prev) => (prev.form ? { ...prev, form: { ...prev.form, ...p } } : prev))
  const togglePreset = (p: MaskPreset, on: boolean) => {
    const presets = on ? [...form.presetsEnabled, p] : form.presetsEnabled.filter((x) => x !== p)
    set({ presetsEnabled: presets, defaultPreset: presets.includes(form.defaultPreset) || form.defaultPreset === "standar_gerai" ? form.defaultPreset : "standar_gerai" })
  }
  async function save() {
    if (pending) return
    const sent = form!
    const mine = ++gen.current
    setPending(true)
    try {
      const s = await api<Settings>("/settings/masking", { body: { offered: sent.offered, presetsEnabled: sent.presetsEnabled, defaultPreset: sent.defaultPreset, maskRecipientOnCod: sent.maskRecipientOnCod, dropshipperSync: sent.dropshipperSync } })
      clearSentDraft(cacheKey, sent)
      saveOk("Pengaturan label tersimpan.")
      if (mine !== gen.current) return
      writeSettingsCache(cacheKey, s)
      // What was changed while saving stays, still unsaved.
      setPair((prev) => ({ saved: s, form: !prev.form || sameForm(prev.form, sent) ? s : { ...prev.form, dropshipperState: s.dropshipperState } }))
    } catch (err) {
      saveFailed(err instanceof ApiError ? err.body.message : "Gagal menyimpan. Coba lagi.")
    } finally {
      if (mine === gen.current) setPending(false)
    }
  }
  /** The owner turned the feature on in Seller Web: only forget the refusal; unsaved edits on this page stay. */
  async function retryDropshipper() {
    if (pending) return
    const mine = ++gen.current
    setPending(true)
    try {
      const s = await api<Settings>("/settings/masking", { body: { dropshipperRetry: true } })
      saveOk("Akan dicoba lagi pada kiriman reseller berikutnya.")
      if (mine !== gen.current) return
      writeSettingsCache(cacheKey, s)
      setPair((prev) => ({ saved: s, form: prev.form && !sameForm(prev.form, prev.saved) ? { ...prev.form, dropshipperState: s.dropshipperState } : s }))
    } catch (err) {
      saveFailed(err instanceof ApiError ? err.body.message : "Gagal menyimpan. Coba lagi.")
    } finally {
      if (mine === gen.current) setPending(false)
    }
  }
  const off = locked || !form.offered
  return (
    <SettingsLayout title="Label & Privasi" description="Atur nama dan nomor yang tercetak di label. Retur kembali ke alamat jemput gerai, kecuali diatur lain di Mengantar.">
      {locked ? <FormAlert tone="warn">Masking label sedang dinonaktifkan GeraiExpress untuk gerai ini. Kasir hanya bisa mencetak Standar Gerai.</FormAlert> : null}
      <SectionCard icon={EyeOffIcon} title="Masking label" description={form.dailyQuota !== null ? `Kuota masking: ${form.dailyQuota} kiriman per hari.` : undefined}>
        <div className="flex flex-col divide-y divide-slate-100">
          <ToggleRow id="mask-on" title="Aktifkan masking label" description="Kasir boleh memilih preset selain Standar Gerai saat mencetak." checked={form.offered} disabled={locked} onCheckedChange={(v) => set({ offered: v })} />
          <fieldset className="py-3" disabled={off}>
            <legend className="sr-only">Preset yang boleh dipilih kasir</legend>
            <p aria-hidden className="text-sm font-medium">Preset yang boleh dipilih kasir</p>
            <div className="mt-2 flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/60 px-3">
              <ToggleRow className="py-1 first:pt-1 last:pb-1" id="p-standar" title="Standar Gerai" description="Selalu aktif." checked disabled onCheckedChange={() => undefined} />
              {OPTIONAL.map((p) => (
                <ToggleRow key={p} className="py-1 first:pt-1 last:pb-1" id={`p-${p}`} title={PRESET_LABEL[p]} description={PRESET_HELP[p]} checked={form.presetsEnabled.includes(p)} disabled={off} onCheckedChange={(v) => togglePreset(p, v)} />
              ))}
            </div>
          </fieldset>
          <fieldset className="py-3" disabled={off}>
            <legend className="sr-only">Preset bawaan</legend>
            <p aria-hidden className="mb-2 text-sm font-medium">Preset bawaan</p>
            <ChoiceGroup
              label="Preset bawaan"
              layout="grid"
              value={form.defaultPreset}
              onValueChange={(p) => set({ defaultPreset: p })}
              choices={(["standar_gerai", ...form.presetsEnabled] as MaskPreset[]).map((p) => ({ value: p, label: PRESET_LABEL[p], disabled: off }))}
            />
          </fieldset>
          <ToggleRow id="mask-cod" className="pt-3" title="Samarkan HP penerima untuk kiriman COD" description="Contoh cetak: 0857****8821." checked={form.maskRecipientOnCod} disabled={off} onCheckedChange={(v) => set({ maskRecipientOnCod: v })} />
        </div>
      </SectionCard>
      <SectionCard icon={StoreIcon} title="Dropshipper" description="Fitur Dropshipper harus aktif di Seller Web Mengantar; bila belum, label gerai tetap memakai nama toko.">
        <ToggleRow id="dropship" title="Kirim nama toko reseller ke Mengantar (Dropshipper)" description="Nama dan HP toko juga tampil di resi dan pelacakan kurir." checked={form.dropshipperSync} disabled={off} onCheckedChange={(v) => set({ dropshipperSync: v })}>
          {off && !locked ? <p className="mt-2 text-xs text-muted-foreground">Nyalakan opsi masking di atas terlebih dahulu untuk mengubah pengaturan ini.</p> : null}
          {form.dropshipperSync && form.dropshipperState === "disabled" ? <div className="mt-3"><CalloutAlert title="Mengantar menolak">Fitur Dropshipper belum aktif di akun ini. Aktifkan di Seller Web Mengantar.<Button variant="outline" className="mt-2 block" disabled={pending} onClick={() => void retryDropshipper()}>Sudah Saya Aktifkan</Button></CalloutAlert></div> : null}
        </ToggleRow>
      </SectionCard>
      <SaveBar dirty={dirty} pending={pending} onCancel={() => setPair((prev) => ({ ...prev, form: prev.saved }))} onSave={save} />
    </SettingsLayout>
  )
}
