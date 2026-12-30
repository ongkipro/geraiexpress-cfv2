import { Building2Icon, FileBadgeIcon, UserRoundCheckIcon } from "lucide-react"
import { TextField } from "../../../components/auth/text-field"
import { Field, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { Textarea } from "../../../components/ui/textarea"
import { Button } from "../../../components/ui/button"
import { sanitizeDigits, sanitizeNpwp, sanitizePhone } from "../../../lib/input"
import { ErrorState, LoadingState } from "../../../shell/states"
import { SaveBar, SettingsLayout, useSettingsForm, type SettingsView } from "../index/shared"
import { stripNpwp } from "../index/draft"
import { ChoiceGroup, SectionCard, StatusBadge } from "../../../components/admin/page"

// Pengaturan › Data Usaha (DEC-218): all optional; NPWP is stored encrypted and only ever shown masked. Typing a new
// NPWP replaces it; `Hapus NPWP` clears it; leaving the field empty keeps the stored one.
const ENTITIES: Array<[string, string]> = [["perorangan", "Perorangan"], ["ud", "UD"], ["cv", "CV"], ["pt", "PT"], ["koperasi", "Koperasi"], ["lainnya", "Lainnya"]]
type Form = { entityType: string; legalName: string; brandName: string; nib: string; npwpMasked: string | null; npwp: string; clearNpwp: boolean; registeredAddress: string; picName: string; picRole: string; picEmail: string; picPhone: string }
const pick = (s: SettingsView): Form => ({
  entityType: s.business.entityType ?? "",
  legalName: s.business.legalName ?? "",
  brandName: s.business.brandName ?? "",
  nib: s.business.nib ?? "",
  npwpMasked: s.business.npwpMasked,
  npwp: "",
  clearNpwp: false,
  registeredAddress: s.business.registeredAddress ?? "",
  picName: s.business.picName ?? "",
  picRole: s.business.picRole ?? "",
  picEmail: s.business.picEmail ?? "",
  picPhone: s.business.picPhone ?? "",
})
const toBody = (f: Form) => {
  const { npwpMasked: _m, clearNpwp, npwp, ...rest } = f
  void _m
  return { ...rest, ...(clearNpwp ? { npwp: "" } : npwp ? { npwp } : {}) }
}

export function DataUsahaPage() {
  const s = useSettingsForm(pick, "business", toBody, stripNpwp)
  if (s.error) return <SettingsLayout title="Data Usaha"><ErrorState message={s.error} onRetry={s.load} /></SettingsLayout>
  if (!s.form) return <SettingsLayout title="Data Usaha"><LoadingState label="Memuat data usaha" /></SettingsLayout>
  const f = s.form
  const set = s.patchForm
  const field = (id: keyof Form & string, label: string, props: Record<string, unknown> = {}, transform?: (v: string) => string) => (
    <Field data-invalid={s.fields[id] ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} value={f[id] as string} onChange={(e) => set({ [id]: transform ? transform(e.target.value) : e.target.value } as Partial<Form>)} aria-invalid={s.fields[id] ? true : undefined} {...props} />
      {s.fields[id] ? <FieldError>{s.fields[id]}</FieldError> : null}
    </Field>
  )
  return (
    <SettingsLayout title="Data Usaha" description="Semua isian opsional. Hanya catatan gerai, belum dipakai untuk faktur.">
      <SectionCard icon={Building2Icon} title="Badan usaha" description="Bentuk dan nama resmi usaha gerai.">
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <legend className="text-sm font-medium">Bentuk usaha</legend>
              {f.entityType ? <Button type="button" variant="ghost" size="sm" onClick={() => set({ entityType: "" })}>Kosongkan pilihan</Button> : null}
            </div>
            {/* Its own container: `Perorangan` must fit its box on a phone with large text too. */}
            <div className="@container">
              <ChoiceGroup label="Bentuk usaha" layout="grid" className="grid-cols-2 @max-[18rem]:grid-cols-1 @[26rem]:grid-cols-3 @[52rem]:grid-cols-6" value={f.entityType || null} onValueChange={(v) => set({ entityType: v })} choices={ENTITIES.map(([id, label]) => ({ value: id, label }))} />
            </div>
          </fieldset>
          <div className="grid gap-4 @sm:grid-cols-2">
            {field("legalName", "Nama resmi", { maxLength: 120 })}
            {field("brandName", "Nama merek", { maxLength: 80 })}
          </div>
          <Field data-invalid={s.fields.registeredAddress ? true : undefined}>
            <FieldLabel htmlFor="registeredAddress">Alamat terdaftar</FieldLabel>
            <Textarea
              id="registeredAddress"
              rows={3}
              className="min-h-[5.5rem]"
              value={f.registeredAddress}
              onChange={(e) => set({ registeredAddress: e.target.value })}
              maxLength={240}
              placeholder="Alamat resmi sesuai akta atau NIB"
              aria-invalid={s.fields.registeredAddress ? true : undefined}
            />
            {s.fields.registeredAddress ? <FieldError>{s.fields.registeredAddress}</FieldError> : null}
          </Field>
        </div>
      </SectionCard>
      <SectionCard
        icon={FileBadgeIcon} title="Legalitas"
        description="NPWP disimpan terenkripsi. Setelah disimpan, hanya 4 angka terakhir yang ditampilkan."
        action={f.npwpMasked && !f.clearNpwp ? <StatusBadge tone="safe" className="tabular-nums">Tersimpan: {f.npwpMasked}</StatusBadge> : null}
      >
        <div className="flex flex-col gap-3">
          <div className="grid items-start gap-4 @sm:grid-cols-2">
            {field("nib", "NIB", { inputMode: "numeric", maxLength: 13, className: "tabular-nums" }, (v) => sanitizeDigits(v, 13))}
            <TextField
              label={f.npwpMasked ? "Ganti NPWP" : "NPWP"}
              name="npwp"
              type="password"
              autoComplete="off"
              inputMode="numeric"
              maxLength={24}
              value={f.npwp}
              onChange={(v) => set({ npwp: sanitizeNpwp(v), clearNpwp: false })}
              error={s.fields.npwp}
              hint={f.npwpMasked ? "15 atau 16 angka. Kosongkan bila tidak diganti." : "15 atau 16 angka."}
            />
          </div>
          {f.clearNpwp ? <p className="text-sm text-danger">NPWP akan dihapus saat disimpan.</p> : null}
          {f.npwpMasked ? <Button variant="ghost" size="sm" className="self-end" onClick={() => set({ clearNpwp: true, npwp: "" })}>Hapus NPWP</Button> : null}
        </div>
      </SectionCard>
      <SectionCard icon={UserRoundCheckIcon} title="Penanggung jawab" description="Orang yang dihubungi untuk urusan administrasi.">
        <div className="grid gap-4 @sm:grid-cols-2">
          {field("picName", "Nama", { maxLength: 80 })}
          {field("picRole", "Jabatan", { maxLength: 60 })}
          {field("picEmail", "Email", { type: "email" })}
          {field("picPhone", "No HP", { type: "tel", inputMode: "tel", autoComplete: "tel", maxLength: 20 }, sanitizePhone)}
        </div>
      </SectionCard>
      <SaveBar dirty={s.dirty} pending={s.pending} onCancel={s.cancel} onSave={s.save} />
    </SettingsLayout>
  )
}
