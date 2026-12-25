import { useEffect, useState } from "react"
import { api } from "../../lib/api"
import { ChoiceGroup } from "../../components/admin/page"

// Preset picker for checkout step 3 (TASK-305, visual 04 priority #4): only presets the gerai offers, a preview of
// what prints, and explicit states for an exhausted quota and the Super Admin kill-switch.
export type MaskPreset = "standar_gerai" | "dropship_toko" | "privasi_penerima_cod" | "full_nama_gerai"
export const PRESET_LABEL: Record<MaskPreset, string> = { standar_gerai: "Standar Gerai", dropship_toko: "Dropship Toko", privasi_penerima_cod: "Privasi Penerima COD", full_nama_gerai: "Full Nama Gerai" }
export const PRESET_HELP: Record<MaskPreset, string> = {
  standar_gerai: "Nama pengirim asli + nama dan WhatsApp gerai.",
  dropship_toko: "Nama & HP toko reseller; nama gerai tidak dicetak.",
  privasi_penerima_cod: "HP penerima disamarkan (0857****8821) dan ongkir tidak dicetak.",
  full_nama_gerai: "Nama gerai dicetak sebagai pengirim.",
}
interface State { presets: MaskPreset[]; defaultPreset: MaskPreset; maskRecipientOnCod?: boolean; quotaLeft: number | null; quotaExhausted: boolean; killSwitchOff: boolean }

const senderMasked = (p: MaskPreset, reseller: boolean) => p === "dropship_toko" || p === "full_nama_gerai" || (p === "privasi_penerima_cod" && reseller)

/** The preset a sender starts with: the preferred one, else the gerai's default; never one the counter cannot use now. */
export function firstPreset(s: Pick<State, "presets" | "defaultPreset" | "quotaExhausted">, prefer: MaskPreset | undefined, reseller: boolean): MaskPreset {
  const usable = (p: MaskPreset | undefined): p is MaskPreset => !!p && s.presets.includes(p) && !(s.quotaExhausted && senderMasked(p, reseller))
  return usable(prefer) ? prefer : usable(s.defaultPreset) ? s.defaultPreset : "standar_gerai"
}

export function PresetPicker({ value, onChange, prefer, preview, reseller, cod }: { value: MaskPreset; onChange: (p: MaskPreset) => void; /** Chosen first, before the gerai's default, when it is offered and its quota is not used up. */ prefer?: MaskPreset; preview: { sender: string; brand: string | null; outlet: string; recipientPhone: string | null }; reseller: boolean; cod: boolean }) {
  const [s, setS] = useState<State | null>(null)
  useEffect(() => {
    api<State>("/masking").then((x) => {
      setS(x)
      const first = firstPreset(x, prefer, reseller)
      if (value === "standar_gerai" && first !== "standar_gerai") onChange(first)
    }).catch(() => setS({ presets: ["standar_gerai"], defaultPreset: "standar_gerai", quotaLeft: null, quotaExhausted: false, killSwitchOff: false }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (!s) return null
  // Same rule as the printed label: this preset, or any COD send when the gerai masks recipient phones on COD.
  const masked = (p: MaskPreset) => (p === "privasi_penerima_cod" || (cod && s.maskRecipientOnCod)) && preview.recipientPhone && preview.recipientPhone.length >= 8 ? `${preview.recipientPhone.slice(0, 4)}****${preview.recipientPhone.slice(-4)}` : preview.recipientPhone
  const printedSender = value === "dropship_toko" || (value === "privasi_penerima_cod" && preview.brand) ? (preview.brand ?? preview.sender) : value === "full_nama_gerai" ? preview.outlet : preview.sender
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium text-slate-700">Label pengirim</legend>
      {/* One preset: nothing to choose — the preview line below says what prints (TASK-729: no extra paragraph). */}
      {s.presets.length === 1 ? (
        s.killSwitchOff ? <p className="text-xs text-muted-foreground">Masking label dinonaktifkan GeraiExpress untuk gerai ini.</p> : null
      ) : (
        <ChoiceGroup
          label="Preset label"
          layout="column"
          value={value}
          onValueChange={onChange}
          choices={s.presets.map((p) => {
            const blocked = s.quotaExhausted && senderMasked(p, reseller)
            // The preview line explains the chosen preset; an option only carries a note when it cannot be chosen.
            return { value: p, label: PRESET_LABEL[p], description: blocked ? "Kuota masking hari ini habis" : undefined, disabled: blocked }
          })}
        />
      )}
      {s.quotaLeft !== null && s.presets.length > 1 ? <p className="text-xs text-muted-foreground tabular-nums">Sisa kuota masking hari ini: {s.quotaLeft}</p> : null}
      <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600" aria-live="polite">
        <span className="text-muted-foreground">Tercetak di label: </span>
        <strong>{printedSender}</strong>
        {value !== "dropship_toko" ? ` · via ${preview.outlet}` : ""}
        {preview.recipientPhone ? ` · HP penerima ${masked(value)}` : ""}
        {value === "privasi_penerima_cod" ? " · ongkir tidak dicetak" : ""}
      </div>
    </fieldset>
  )
}
