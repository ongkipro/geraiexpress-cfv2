import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { useLoadedAt, useTabReturnReload } from "../../lib/use-fresh"
import { FROM_LIST } from "../../lib/use-back-to-list"
import { wibClock } from "../../lib/utils"
import { ConfirmButton } from "../../components/admin/confirm-button"
import { Link } from "@tanstack/react-router"
import { HistoryIcon, MapPinIcon, PlusIcon, SearchXIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { LinkButton } from "../../components/admin/link-button"
import { DEFAULT_PAGE_SIZE, PageNav } from "../../components/admin/pagination"
import { PreciseAreaPicker, type Area } from "../../components/area-picker"
import { TextField } from "../../components/auth/text-field"
import { Button } from "../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Textarea } from "../../components/ui/textarea"
import { api, ApiError } from "../../lib/api"
import { sanitizePhone } from "../../lib/input"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { ContactDialog, focusFirstInvalid, prefillContactQuery, useContactListUrl, useRevealBanner, RiskChip, type RiskBadge } from "./shared"
import { SectionCard, TabStrip } from "../../components/admin/page"

// Kontak › Penerima (visual 06 §2): address book with live shipment count, COD history badge, and 20/page pagination.
interface Recipient {
  id: string
  name: string
  phone: string
  mengantar_area_id: string | null
  subdistrict_name: string | null
  postal_code: string | null
  street_address: string
  address_note: string | null
  cod_delivered_count: number
  cod_rts_count: number
  shipments_count?: number
  risk: { badge: RiskBadge; rtsBps: number | null }
}
type RecipientsResp = { items: Recipient[]; total: number; page: number; pageSize: number; totalPages: number }

export function PenerimaPage() {
  const w = useWorkspace()
  const owner = isOwner(w)
  const { search, q, setQ, urlQ, page, setPage, set } = useContactListUrl("/kontak/penerima")
  // Archived contacts: the way to `Hapus Data Pribadi`, which only the owner has.
  const archived = owner && search.jenis === "arsip"
  const [data, setData] = useState<RecipientsResp | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Recipient | "new" | null>(null)
  const gen = useRef(0)
  const { loadedAt, mark } = useLoadedAt()
  const load = useCallback(() => {
    const mine = ++gen.current
    setLoading(true)
    api<RecipientsResp>(`/contacts/recipients?q=${encodeURIComponent(urlQ)}&page=${page}&limit=${DEFAULT_PAGE_SIZE}${archived ? "&jenis=arsip" : ""}`)
      .then((d) => {
        if (mine !== gen.current) return
        setError(null)
        setData(d)
        mark()
      })
      .catch((e) => mine === gen.current && setError(e instanceof ApiError ? e.body.message : "Daftar penerima tidak dapat dimuat."))
      .finally(() => {
        if (mine === gen.current) setLoading(false)
      })
  }, [urlQ, page, archived, mark])
  useTabReturnReload(load, loadedAt)
  useEffect(() => {
    const t = setTimeout(load, 0)
    return () => clearTimeout(t)
  }, [load])
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageTitle title="Penerima" description={`Klik nama penerima atau Riwayat untuk melihat semua paket yang pernah diterima dan status INV.${loadedAt ? ` Diperbarui ${wibClock(loadedAt)} WIB.` : ""}`}>
        <Button onClick={() => setEditing("new")}>
          <PlusIcon aria-hidden /> Tambah Penerima
        </Button>
      </PageTitle>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {owner ? (
          <TabStrip
            ariaLabel="Status penerima"
            activeId={archived ? "arsip" : "aktif"}
            items={[
              { id: "aktif", label: "Aktif", onClick: () => set({ jenis: undefined, page: undefined }) },
              { id: "arsip", label: "Arsip", onClick: () => set({ jenis: "arsip", page: undefined }) },
            ]}
          />
        ) : null}
        <Input
          aria-label="Cari nama, nomor HP atau kecamatan"
          placeholder="Cari nama, nomor HP atau kecamatan"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="lg:w-96"
          type="search"
        />
      </div>
      <SectionCard id="daftar-penerima" icon={MapPinIcon} title="Daftar penerima" description="Buku alamat tujuan dan ringkasan riwayat COD." flush>
        {error ? (
          <div className="p-4 md:p-5"><ErrorState message={error} onRetry={load} /></div>
        ) : !data ? (
          <div className="p-4 md:p-5"><LoadingState label="Memuat penerima" /></div>
        ) : (
          <DataTableShell
            bare
            caption="Daftar penerima"
            rows={data.items}
            rowKey={(r) => r.id}
            empty={
              urlQ ? (
                <EmptyState icon={SearchXIcon} title="Tidak ada yang cocok" body="Coba kata kunci lain." action={<Button variant="outline" onClick={() => { setQ(""); set({ q: undefined, page: undefined }) }}>Hapus filter</Button>} />
              ) : archived ? (
                <EmptyState icon={MapPinIcon} title="Arsip kosong" body="Penerima yang diarsipkan muncul di sini." />
              ) : (
                <EmptyState icon={MapPinIcon} title="Belum ada penerima" body="Penerima tersimpan otomatis saat kiriman dibuat, atau tambahkan sekarang." action={<Button onClick={() => setEditing("new")}>Tambah Penerima</Button>} />
              )
            }
            footer={
              <PageNav
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                pageSize={data.pageSize}
                onPageChange={setPage}
                itemLabel="penerima"
                loading={loading}
              />
            }
            columns={[
              {
                key: "nama",
                header: "Nama & nomor HP",
                wrap: true,
                className: "min-w-0 lg:min-w-36",
                cell: (r) => (
                  <div className="flex flex-col">
                    <Link to="/kontak/penerima/$id" params={{ id: r.id }} state={FROM_LIST} className="font-medium text-primary underline-offset-4 hover:underline">
                      {r.name}
                    </Link>
                    <span className="text-xs text-muted-foreground tabular-nums">{r.phone}</span>
                  </div>
                ),
              },
              {
                key: "alamat",
                header: "Kecamatan & alamat",
                wrap: true,
                className: "min-w-0 lg:min-w-36",
                cell: (r) => (
                  <div className="flex flex-col">
                    <span>{r.subdistrict_name ?? "—"}{r.postal_code ? ` ${r.postal_code}` : ""}</span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{r.street_address}</span>
                  </div>
                ),
              },
              {
                key: "kiriman",
                header: "Kiriman",
                align: "right",
                wide: true,
                cell: (r) => (
                  <Link to="/kontak/penerima/$id" params={{ id: r.id }} state={FROM_LIST} className="font-medium text-primary underline-offset-4 hover:underline tabular-nums">
                    {r.shipments_count ?? 0}
                  </Link>
                ),
              },
              {
                key: "cod",
                header: "Riwayat COD",
                cell: (r) => <RiskChip badge={r.risk.badge} delivered={r.cod_delivered_count} rts={r.cod_rts_count} rtsBps={r.risk.rtsBps} stackOnTablet />,
              },
              {
                key: "aksi",
                header: <span className="sr-only">Aksi</span>,
                align: "right",
                cell: (r) => (
                  <div className="flex justify-end gap-1.5">
                    {/* Below 1024 px the name and the count already open the history; the row keeps `Ubah` in view. */}
                    <LinkButton variant="ghost" size="sm" className="max-lg:hidden" to="/kontak/penerima/$id" params={{ id: r.id } as never} state={FROM_LIST}>
                      <HistoryIcon aria-hidden data-icon="inline-start" /> Riwayat
                    </LinkButton>
                    {archived ? null : <Button variant="outline" size="sm" onClick={() => setEditing(r)}>Ubah</Button>}
                  </div>
                ),
              },
            ]}
            mobile={(r) => (
              <div className="flex flex-col gap-1.5 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <Link to="/kontak/penerima/$id" params={{ id: r.id }} state={FROM_LIST} className="-my-3 inline-block py-3 md:my-0 md:py-0 font-semibold text-primary underline-offset-4 hover:underline">
                    {r.name}
                  </Link>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">{r.shipments_count ?? 0} kiriman</span>
                </div>
                <span className="text-muted-foreground tabular-nums">{r.phone}</span>
                <span className="break-words text-xs text-muted-foreground">{r.subdistrict_name ?? "—"} · {r.street_address}</span>
                <div><RiskChip badge={r.risk.badge} delivered={r.cod_delivered_count} rts={r.cod_rts_count} rtsBps={r.risk.rtsBps} /></div>
                {archived ? null : (
                  <div className="mt-1 flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setEditing(r)}>Ubah</Button>
                  </div>
                )}
              </div>
            )}
          />
        )}
      </SectionCard>
      <ContactDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing === "new" ? "Penerima Baru" : "Ubah Penerima"}
        description="Pilih kecamatan dan kelurahan; kode pos terisi otomatis."
      >
        {editing ? (
          <RecipientForm
            key={editing === "new" ? "new" : editing.id}
            recipient={editing === "new" ? null : editing}
            canArchive={owner}
            onSaved={() => {
              setEditing(null)
              load()
            }}
            onCancel={() => setEditing(null)}
          />
        ) : null}
      </ContactDialog>
    </div>
  )
}

/** Server field errors this form shows under a field. */
const FIELD_KEYS = ["name", "phone", "areaId", "postalCode", "street"]

export function RecipientForm({
  initialArea,
  initialQuery,
  recipient,
  canArchive,
  onSaved,
  onCancel,
  inline = false,
}: {
  recipient: Recipient | null
  canArchive: boolean
  onSaved: (saved?: Recipient) => void
  onCancel?: () => void
  initialArea?: Area | null
  initialQuery?: string
  /** Rendered inside a page card instead of a sheet (phones, DEC-260). */
  inline?: boolean
}) {
  const pre = recipient ? null : prefillContactQuery(initialQuery)
  const [name, setName] = useState(recipient?.name ?? pre?.name ?? "")
  const [phone, setPhone] = useState(recipient?.phone ?? pre?.phone ?? "")
  const [street, setStreet] = useState(recipient?.street_address ?? "")
  const [note, setNote] = useState(recipient?.address_note ?? "")
  const [area, setArea] = useState<Area | null>(recipient?.mengantar_area_id ? { id: recipient.mengantar_area_id, label: recipient.subdistrict_name ?? "", postalCode: recipient.postal_code } : (initialArea ?? null))
  const [postalCode, setPostalCode] = useState(recipient?.postal_code ?? initialArea?.postalCode ?? "")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const saving = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => focusFirstInvalid(formRef.current), [errors])
  const bannerRef = useRevealBanner(msg)
  async function submit(e: FormEvent) {
    e.preventDefault()
    // DEC-251 Sol R3: one save at a time (a second Enter or click while the POST is pending sends nothing; the ref
    // also covers two clicks before the disabled state has rendered).
    if (pending || saving.current) return
    saving.current = true
    setPending(true)
    setErrors({})
    setMsg(null)
    try {
      const body = { name, phone, street, note: note || null, areaId: area?.id ?? "", areaLabel: area?.label ?? "", postalCode: postalCode || null }
      // The POST answers with the full contact (same shape as GET): callers use it directly, no second request.
      const r = await api<{ item: Recipient }>(recipient ? `/contacts/recipients/${recipient.id}` : "/contacts/recipients", { body })
      onSaved(r.item)
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        // An error shown under its field is not repeated in the banner (TASK-721); anything else still is.
        if (!Object.keys(err.body.field_errors ?? {}).some((k) => FIELD_KEYS.includes(k))) setMsg(err.body.message)
      } else setMsg("Gagal menyimpan. Coba lagi.")
    } finally {
      saving.current = false
      setPending(false)
    }
  }
  return (
    // min-h-full + flex-1 (TASK-721): a short form still puts Batal | Simpan at the bottom of the phone sheet. `inline`
    // (DEC-260, TASK-725): the form unfolds inside a /kasir card, so no padding of its own and a plain footer row.
    <form ref={formRef} onSubmit={submit} className={inline ? "flex flex-col gap-4" : "flex min-h-full flex-col"} noValidate>
      <div className={inline ? "flex flex-col gap-4" : "flex flex-1 flex-col gap-4 px-5 pt-5 pb-12 sm:px-6 sm:pb-8"}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <TextField label="Nama penerima" name="name" value={name} onChange={setName} error={errors.name} placeholder="Masukkan nama penerima" required maxLength={80} />
          <TextField label="Nomor HP penerima" name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={phone} onChange={(v) => setPhone(sanitizePhone(v))} error={errors.phone} placeholder="Masukkan nomor HP / WhatsApp" hint="Contoh: 0857-1234-5678" required />
        </div>
        <PreciseAreaPicker
          label="Wilayah tujuan"
          value={area}
          postalCode={postalCode}
          onChange={setArea}
          onPostalCodeChange={setPostalCode}
          error={errors.areaId}
          postalError={errors.postalCode}
        />
        <Field data-invalid={errors.street ? true : undefined}>
          <FieldLabel htmlFor="recipient-street">Alamat lengkap</FieldLabel>
          <Textarea
            id="recipient-street"
            name="street"
            rows={3}
            className="min-h-[5.5rem]"
            value={street}
            onChange={(e) => setStreet(e.target.value)}
            maxLength={200}
            required
            placeholder="Mis. Jl. Melati No. 12, RT 03/RW 05"
            aria-invalid={errors.street ? true : undefined}
          />
          {errors.street ? <FieldError>{errors.street}</FieldError> : <FieldDescription>Tulis lengkap: nama jalan, nomor rumah, RT/RW, blok atau gang.</FieldDescription>}
        </Field>
        <TextField label="Patokan (opsional)" name="note" value={note} onChange={setNote} maxLength={200} placeholder="Mis. rumah pagar hijau sebelah minimarket" />
        {msg ? <p ref={bannerRef} role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{msg}</p> : null}
      </div>
      <div className={inline ? "flex flex-col-reverse gap-2 border-t border-slate-200/80 pt-3" : "sticky bottom-0 z-10 flex flex-col-reverse gap-2 border-t border-slate-200/80 bg-slate-50/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4"}>
        <div className="max-sm:empty:hidden">
          {recipient && canArchive ? (
            <ConfirmButton
              variant="outline"
              disabled={pending}
              confirmLabel="Ya, arsipkan"
              onConfirm={async () => {
                if (pending) return
                setPending(true)
                setMsg(null)
                try {
                  await api(`/contacts/recipients/${recipient.id}/archive`, { body: {} })
                  onSaved()
                } catch (err) {
                  setMsg(err instanceof ApiError ? err.body.message : "Gagal mengarsipkan penerima.")
                } finally {
                  setPending(false)
                }
              }}
            >
              Arsipkan
            </ConfirmButton>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 *:only:col-span-2 sm:flex sm:flex-row sm:items-center">
          {onCancel ? <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>Batal</Button> : null}
          <Button type="submit" disabled={pending}>{pending ? "Menyimpan…" : inline ? "Simpan & pakai" : "Simpan"}</Button>
        </div>
      </div>
    </form>
  )
}
