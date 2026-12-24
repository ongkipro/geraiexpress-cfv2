import { courierLabel } from "../../lib/status"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../ui/select"

// Courier codes as stored on the INV (`courier_code`).
const CODES = ["JT", "JNE", "SiCepat", "Sap", "iDexpress", "lion", "anteraja", "pos", "spx"]
const ITEMS = [{ value: "", label: "Semua kurir" }, ...CODES.map((c) => ({ value: c, label: courierLabel(c) }))]

/** `Kurir` filter of the Kiriman list and Cetak Resi Massal; empty = every courier. */
export function CourierFilter({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  return (
    <Select items={ITEMS} value={CODES.includes(value) ? value : ""} onValueChange={(v) => onChange(v ?? "")}>
      <SelectTrigger aria-label="Kurir" className="w-full sm:w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ITEMS.map((o) => (
            <SelectItem key={o.value || "semua"} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
