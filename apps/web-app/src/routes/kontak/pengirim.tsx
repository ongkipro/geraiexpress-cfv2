import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { useLoadedAt, useTabReturnReload } from "../../lib/use-fresh"
import { FROM_LIST } from "../../lib/use-back-to-list"
import { wibClock } from "../../lib/utils"
import { ConfirmButton } from "../../components/admin/confirm-button"
import { flushSync } from "react-dom"
import { Link } from "@tanstack/react-router"
import { CheckIcon, HistoryIcon, MessageCircleIcon, PlusIcon, SearchXIcon, SendIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { AnchorButton, LinkButton } from "../../components/admin/link-button"
import { SectionCard, StatusBadge, TabStrip, ToggleRow } from "../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav } from "../../components/admin/pagination"
import { PreciseAreaPicker, type Area } from "../../components/area-picker"
import { TextField } from "../../components/auth/text-field"
import { Button } from "../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Textarea } from "../../components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { api, ApiError } from "../../lib/api"
import { sanitizePhone } from "../../lib/input"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { ContactDialog, focusFirstInvalid, prefillContactQuery, useContactListUrl, useRevealBanner } from "./shared"
import { useIsMobile } from "../../hooks/use-mobile"

// Kontak › Pengirim (visual 06 §2, visual 07, DEC-212): walk-in senders and reseller/dropship brands. WA verification =
// operator confirms at the counter after a click-to-chat.
interface Sender {
  id: string
  sender_kind: "walk_in" | "reseller_dropship"
  true_name: string
  true_phone: string
  wa_verified_at: number | null
  true_street: string | null
  true_area_id: string | null
  true_area_label: string | null
  true_postal_code?: string | null
  display_brand_name: string | null
  display_brand_phone: string | null
  hide_gerai_branding: number
  shipments_count: number
}
type Filter = "all" | "reseller_dropship" | "walk_in" | "arsip"

type SendersResp = { items: Sender[]; counts: Record<Exclude<Filter, "arsip">, number>; total: number; page: number; pageSize: number; totalPages: number }

export function PengirimPage() {
  const w = useWorkspace()
  const owner = isOwner(w)
  const { search, q, setQ, urlQ, page, setPage, set } = useContactListUrl("/kontak/pengirim")
  const filter: Filter = search.jenis === "reseller_dropship" || search.jenis === "walk_in" || (owner && search.jenis === "arsip") ? search.jenis : "all"
  const [data, setData] = useState<SendersResp | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Sender | "new" | null>(null)
  // `+ Buat › Tambah Kontak` (DEC-276) lands on `?tambah=1`: open the new-sender form, then drop the flag (replace).
  const wantsAdd = search.tambah != null
  if (wantsAdd && editing === null) setEditing("new")
  useEffect(() => {
    if (wantsAdd) set({ tambah: undefined })
  }, [wantsAdd, set])
  const gen = useRef(0)
  const { loadedAt, mark } = useLoadedAt()
  const load = useCallback(() => {
    const mine = ++gen.current
    setLoading(true)
    api<SendersResp>(`/contacts/senders?jenis=${filter}&q=${encodeURIComponent(urlQ)}&page=${page}&limit=${DEFAULT_PAGE_SIZE}`)
      .then((d) => {
        if (mine !== gen.current) return
        setError(null)
        setData(d)
        mark()
      })
      .catch((e) => mine === gen.current && setError(e instanceof ApiError ? e.body.message : "Daftar pengirim tidak dapat dimuat."))
      .finally(() => {
        if (mine === gen.current) setLoading(false)
      })
  }, [filter, urlQ, page, mark])
  useTabReturnReload(load, loadedAt)
  useEffect(() => {
    const t = setTimeout(load, 0)
    return () => clearTimeout(t)
  }, [load])
  const filtered = urlQ.length > 0 || filter !== "all"

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageTitle title="Pengirim" description={`Klik nama pengirim atau Riwayat untuk melihat seluruh riwayat kiriman dan status INV.${loadedAt ? ` Diperbarui ${wibClock(loadedAt)} WIB.` : ""}`}>
        <Button onClick={() => setEditing("new")}>
          <PlusIcon aria-hidden /> Tambah Pengirim
        </Button>
      </PageTitle>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <TabStrip
          ariaLabel="Jenis pengirim"
          activeId={filter}
          items={[
            { id: "all", label: "Semua", badge: { count: data?.counts.all ?? 0, tone: "primary" }, onClick: () => set({ jenis: undefined, page: undefined }) },
            { id: "reseller_dropship", label: "Dropship", badge: { count: data?.counts.reseller_dropship ?? 0, tone: "primary" }, onClick: () => set({ jenis: "reseller_dropship", page: undefined }) },
            { id: "walk_in", label: "Umum", badge: { count: data?.counts.walk_in ?? 0, tone: "primary" }, onClick: () => set({ jenis: "walk_in", page: undefined }) },
            // Archived contacts: the way to `Hapus Data Pribadi`, which only the owner has.
            ...(owner ? [{ id: "arsip", label: "Arsip", onClick: () => set({ jenis: "arsip", page: undefined }) }] : []),
          ]}
        />
        <Input
          aria-label="Cari nama, toko atau nomor HP"
          placeholder="Cari nama, toko atau nomor HP"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="lg:w-80"
          type="search"
        />
      </div>
      <SectionCard id="daftar-pengirim" icon={SendIcon} title="Daftar pengirim" description="Pengirim yang sudah tersimpan di buku kontak gerai." flush>
        {error ? (
          <div className="p-4 md:p-5"><ErrorState message={error} onRetry={load} /></div>
        ) : !data ? (
          <div className="p-4 md:p-5"><LoadingState label="Memuat pengirim" /></div>
        ) : (
          <DataTableShell
            bare
            caption="Daftar pengirim"
            rows={data.items}
            rowKey={(s) => s.id}
            empty={
              filter === "arsip" && !urlQ ? (
                <EmptyState icon={SendIcon} title="Arsip kosong" body="Pengirim yang diarsipkan muncul di sini." />
              ) : filtered ? (
                <EmptyState icon={SearchXIcon} title="Tidak ada yang cocok" body="Coba kata kunci lain atau hapus filter." action={<Button variant="outline" onClick={() => { setQ(""); set({ q: undefined, jenis: undefined, page: undefined }) }}>Hapus filter</Button>} />
              ) : (
                <EmptyState icon={SendIcon} title="Belum ada pengirim" body="Pengirim tersimpan otomatis saat kiriman dibuat, atau tambahkan sekarang." action={<Button onClick={() => setEditing("new")}>Tambah Pengirim</Button>} />
              )
            }
            footer={
              <PageNav
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                pageSize={data.pageSize}
                onPageChange={setPage}
                itemLabel="pengirim"
                loading={loading}
              />
            }
            columns={[
              {
                key: "pengirim",
                header: "Pengirim asli (WA retur)",
                wrap: true,
                cell: (s) => (
                  <div className="flex flex-col">
                    <Link to="/kontak/pengirim/$id" params={{ id: s.id }} state={FROM_LIST} className="font-medium text-primary underline-offset-4 hover:underline">
                      {s.true_name}
                    </Link>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      WA {s.true_phone} {s.wa_verified_at ? <span className="text-safe">· terverifikasi</span> : null}
                    </span>
                  </div>
                ),
              },
              {
                key: "brand",
                header: "Nama tercetak",
                wrap: true,
                cell: (s) => (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>{s.display_brand_name ?? s.true_name}</span>
                    {s.sender_kind === "reseller_dropship" ? <StatusBadge tone="primary">Dropship</StatusBadge> : null}
                  </span>
                ),
              },
              {
                key: "kiriman",
                header: "Kiriman",
                align: "right",
                cell: (s) => (
                  <Link to="/kontak/pengirim/$id" params={{ id: s.id }} state={FROM_LIST} className="font-medium text-primary underline-offset-4 hover:underline tabular-nums">
                    {s.shipments_count}
                  </Link>
                ),
              },
              {
                key: "aksi",
                header: <span className="sr-only">Aksi</span>,
                align: "right",
                cell: (s) => (
                  <div className="flex justify-end gap-1.5">
                    {/* Below 1024 px the name and the count already open the history; the row keeps `Ubah` in view. */}
                    <LinkButton variant="ghost" size="sm" className="max-lg:hidden" to="/kontak/pengirim/$id" params={{ id: s.id } as never} state={FROM_LIST}>
                      <HistoryIcon aria-hidden data-icon="inline-start" /> Riwayat
                    </LinkButton>
                    {filter === "arsip" ? null : <Button variant="outline" size="sm" onClick={() => setEditing(s)}>Ubah</Button>}
                  </div>
                ),
              },
            ]}
            mobile={(s) => (
              <div className="flex flex-col gap-1.5 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <Link to="/kontak/pengirim/$id" params={{ id: s.id }} state={FROM_LIST} className="-my-3 inline-block py-3 md:my-0 md:py-0 font-semibold text-primary underline-offset-4 hover:underline">
                    {s.display_brand_name ?? s.true_name}
                  </Link>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">{s.shipments_count} kiriman</span>
                </div>
                <span className="break-words text-muted-foreground tabular-nums">
                  {s.true_name} · {s.true_phone}{s.wa_verified_at ? <span className="text-safe"> · terverifikasi</span> : ""}
                </span>
                {s.sender_kind === "reseller_dropship" ? <div><StatusBadge tone="primary">Dropship</StatusBadge></div> : null}
                {filter === "arsip" ? null : (
                  <div className="mt-1 flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setEditing(s)}>Ubah</Button>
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
        title={editing === "new" ? "Pengirim Baru" : "Ubah Pengirim"}
        description="Tersimpan ke buku kontak pengirim."
      >
        {editing ? (
          <SenderForm
            key={editing === "new" ? "new" : editing.id}
            sender={editing === "new" ? null : editing}
            owner={owner}
            onSaved={() => {
              setEditing(null)
              load()
            }}
            onCancel={() => setEditing(null)}
            onVerified={load}
          />
        ) : null}
      </ContactDialog>
    </div>
  )
}

// A neutral segmented switch (TASK-721): the white pill marks the choice, so Simpan stays the only blue control.
const KIND_ITEM = "w-full rounded-md text-slate-600 hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm aria-pressed:hover:bg-white aria-pressed:active:bg-white"

/** Server field errors this form shows under a field (the address opens itself on an address error). */
const FIELD_KEYS = ["name", "phone", "areaId", "postalCode", "street"]
const BRAND_KEYS = ["brandName", "brandPhone"]

export function SenderForm({
  sender,
  owner,
  onSaved,
  onCancel,
  onVerified,
  initialQuery,
  inline = false,
}: {
  sender: Sender | null
  owner: boolean
  onSaved: (saved?: Sender) => void
  onCancel?: () => void
  onVerified?: () => void
  initialQuery?: string
  /** Rendered inside a page card instead of a sheet (phones, DEC-260). */
  inline?: boolean
}) {
  const pre = sender ? null : prefillContactQuery(initialQuery)
  const [kind, setKind] = useState<Sender["sender_kind"]>(sender?.sender_kind ?? "walk_in")
  const [name, setName] = useState(sender?.true_name ?? pre?.name ?? "")
  const [phone, setPhone] = useState(sender?.true_phone ?? pre?.phone ?? "")
  const [street, setStreet] = useState(sender?.true_street ?? "")
  const [area, setArea] = useState<Area | null>(sender?.true_area_id ? { id: sender.true_area_id, label: sender.true_area_label ?? "", postalCode: sender.true_postal_code ?? null } : null)
  const [postalCode, setPostalCode] = useState(sender?.true_postal_code ?? "")
  const [brand, setBrand] = useState(sender?.display_brand_name ?? "")
  const [brandPhone, setBrandPhone] = useState(sender?.display_brand_phone ?? "")
  const [hide, setHide] = useState(sender?.hide_gerai_branding === 1)
  const [errors, setErrors] = useState<Record<string, string>>({})
  // `keys`: the field errors that came with the message — the banner stays hidden while one of them shows under its
  // field, decided at render so switching the sender kind afterwards cannot hide an error (TASK-721 R2).
  const [msg, setMsg] = useState<{ text: string; keys: string[] } | null>(null)
  const [verified, setVerified] = useState<number | null>(sender?.wa_verified_at ?? null)
  const [pending, setPending] = useState(false)
  const saving = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  // Phones (TASK-721): the optional address waits behind `+ Tambah alamat` so a walk-in sender is two fields.
  const onPhone = useIsMobile()
  const [addrOpen, setAddrOpen] = useState(!!(sender?.true_area_id || sender?.true_street || sender?.true_postal_code))
  const addrRef = useRef<HTMLDivElement>(null)
  const addrErr = !!(errors.areaId || errors.postalCode || errors.street)
  const showAddr = !onPhone || addrOpen || addrErr
  useEffect(() => focusFirstInvalid(formRef.current), [errors])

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
      const body = {
        senderKind: kind,
        name,
        phone,
        street: street || null,
        areaId: area?.id ?? null,
        areaLabel: area?.label ?? null,
        postalCode: postalCode || null,
        brandName: brand || null,
        brandPhone: brandPhone || null,
        hideGeraiBranding: hide,
      }
      // The POST answers with the full contact (same shape as GET): callers use it directly, no second request.
      const r = await api<{ item: Sender }>(sender ? `/contacts/senders/${sender.id}` : "/contacts/senders", { body })
      onSaved(r.item)
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        setMsg({ text: err.body.message, keys: Object.keys(err.body.field_errors ?? {}) })
      } else setMsg({ text: "Gagal menyimpan. Coba lagi.", keys: [] })
    } finally {
      saving.current = false
      setPending(false)
    }
  }
  async function verify() {
    if (!sender || pending) return
    setPending(true)
    setMsg(null)
    try {
      const r = await api<{ item: Sender }>(`/contacts/senders/${sender.id}/verify-wa`, { body: {} })
      setVerified(r.item.wa_verified_at)
      onVerified?.()
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.body.message : "Gagal memverifikasi WhatsApp.", keys: [] })
    } finally {
      setPending(false)
    }
  }
  async function archive() {
    if (!sender || pending) return
    setPending(true)
    setMsg(null)
    try {
      await api(`/contacts/senders/${sender.id}/archive`, { body: {} })
      onSaved()
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.body.message : "Gagal mengarsipkan pengirim.", keys: [] })
    } finally {
      setPending(false)
    }
  }
  // An error shown under its field is not repeated in the banner (TASK-721); brand fields show only for a dropship sender.
  const onScreen = kind === "reseller_dropship" ? [...FIELD_KEYS, ...BRAND_KEYS] : FIELD_KEYS
  const banner = msg && !msg.keys.some((k) => onScreen.includes(k)) ? msg.text : null
  const bannerRef = useRevealBanner(banner)
  const waDigits = phone.replace(/\D/g, "")
  const wa = waDigits ? `62${waDigits.replace(/^(62|0)/, "")}` : ""
  return (
    // min-h-full + flex-1 (TASK-721): a short form still puts Batal | Simpan at the bottom of the phone sheet. `inline`
    // (DEC-260, TASK-725): the form unfolds inside a /kasir card, so no padding of its own and a plain footer row.
    <form ref={formRef} onSubmit={submit} className={inline ? "flex flex-col gap-4" : "flex min-h-full flex-col"} noValidate>
      <div className={inline ? "flex flex-col gap-4" : "flex flex-1 flex-col gap-4 px-5 pt-5 pb-12 sm:px-6 sm:pb-8"}>
        <ToggleGroup value={[kind]} onValueChange={(v) => v[0] && setKind(v[0] as Sender["sender_kind"])} aria-label="Jenis pengirim" spacing={1} className="grid w-full grid-cols-2 bg-slate-100 p-1">
          <ToggleGroupItem value="walk_in" className={KIND_ITEM}>Umum</ToggleGroupItem>
          <ToggleGroupItem value="reseller_dropship" className={KIND_ITEM}>Dropship</ToggleGroupItem>
        </ToggleGroup>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <TextField label={kind === "reseller_dropship" ? "Nama pengirim asli" : "Nama pengirim"} name="name" value={name} onChange={setName} error={errors.name} placeholder="Masukkan nama pengirim" required maxLength={80} />
          <TextField label="Nomor WhatsApp" name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={phone} onChange={(v) => setPhone(sanitizePhone(v))} error={errors.phone} placeholder="Masukkan nomor WhatsApp" hint="Contoh: 0812-3456-7890" required />
        </div>
        {sender ? (
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            {verified && phone === sender.true_phone ? (
              <p className="flex items-center gap-2 text-base md:text-sm text-safe"><CheckIcon aria-hidden className="size-5" /> WhatsApp terverifikasi di loket</p>
            ) : (
              <>
                <p className="text-base md:text-sm text-muted-foreground">Kirim pesan uji, lalu tanyakan ke pengirim apakah pesan sudah diterima.</p>
                <div className="flex flex-wrap gap-2">
                  {wa ? (
                    <AnchorButton
                      variant="outline"
                      href={`https://wa.me/${wa}?text=${encodeURIComponent("Halo, ini pesan uji dari gerai untuk memastikan nomor WhatsApp Anda aktif.")}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircleIcon aria-hidden className="text-safe" /> Kirim pesan uji
                    </AnchorButton>
                  ) : null}
                  <Button type="button" variant="outline" onClick={verify} disabled={pending || phone !== sender.true_phone}>{pending ? "Memverifikasi…" : "Pengirim sudah menerima"}</Button>
                </div>
                {phone !== sender.true_phone ? <p className="text-xs text-muted-foreground">Simpan perubahan nomor dulu sebelum memverifikasi.</p> : null}
              </>
            )}
          </div>
        ) : null}
        {kind === "reseller_dropship" ? (
          <div className="flex flex-col gap-3.5 rounded-lg border border-slate-200/90 bg-slate-50/55 p-3.5 max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:bg-transparent max-md:px-0 max-md:pb-0">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <TextField label="Nama toko tercetak di label" name="brandName" value={brand} onChange={setBrand} error={errors.brandName} placeholder="Masukkan nama toko" maxLength={60} required />
              <TextField label="Nomor HP tercetak di label (opsional)" name="brandPhone" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={brandPhone} onChange={(v) => setBrandPhone(sanitizePhone(v))} error={errors.brandPhone} placeholder="Masukkan nomor HP toko" />
            </div>
            <ToggleRow
              id="sender-hide-gerai"
              title="Sembunyikan nama gerai di label"
              checked={hide}
              onCheckedChange={setHide}
            />
          </div>
        ) : null}
        {showAddr ? (
          // Focus lands here when `Tambah alamat` opens it (the button that had focus is gone).
          <div ref={addrRef} tabIndex={-1} className="flex flex-col gap-4 outline-none">
        <PreciseAreaPicker
          label="Wilayah pengirim (opsional)"
          value={area}
          postalCode={postalCode}
          onChange={setArea}
          onPostalCodeChange={setPostalCode}
          error={errors.areaId}
          postalError={errors.postalCode}
          optional
        />
        <Field data-invalid={errors.street ? true : undefined}>
          <FieldLabel htmlFor="sender-street">Alamat pengirim (opsional)</FieldLabel>
          <Textarea
            id="sender-street"
            name="street"
            rows={3}
            className="min-h-[5.5rem]"
            value={street}
            onChange={(e) => setStreet(e.target.value)}
            maxLength={200}
            placeholder="Nama jalan, nomor rumah/toko, RT/RW"
            aria-invalid={errors.street ? true : undefined}
          />
          {errors.street ? <FieldError>{errors.street}</FieldError> : <FieldDescription className="max-md:hidden">Opsional; berguna untuk alamat retur.</FieldDescription>}
        </Field>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="justify-start border-dashed"
            onClick={() => {
              flushSync(() => setAddrOpen(true))
              addrRef.current?.focus()
            }}
          >
            <PlusIcon aria-hidden /> Tambah alamat (opsional)
          </Button>
        )}
        {banner ? <p ref={bannerRef} role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{banner}</p> : null}
      </div>
      <div className={inline ? "flex flex-col-reverse gap-2 border-t border-slate-200/80 pt-3" : "sticky bottom-0 z-10 flex flex-col-reverse gap-2 border-t border-slate-200/80 bg-slate-50/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4"}>
        <div className="max-sm:empty:hidden">
          {sender && owner ? <ConfirmButton variant="outline" disabled={pending} confirmLabel="Ya, arsipkan" onConfirm={() => void archive()}>Arsipkan</ConfirmButton> : null}
        </div>
        <div className="grid grid-cols-2 gap-2 *:only:col-span-2 sm:flex sm:flex-row sm:items-center">
          {onCancel ? <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>Batal</Button> : null}
          <Button type="submit" disabled={pending}>{pending ? "Menyimpan…" : inline ? "Simpan & pakai" : "Simpan"}</Button>
        </div>
      </div>
    </form>
  )
}
