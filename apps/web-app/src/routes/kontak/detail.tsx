import { Link, useParams } from "@tanstack/react-router"
import { ArrowLeftIcon, CheckIcon, MapPinIcon, MessageCircleIcon, PencilIcon, PlusIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { AnchorButton, LinkButton } from "../../components/admin/link-button"
import { Panel, StatusBadge } from "../../components/admin/page"
import { DEFAULT_PAGE_SIZE } from "../../components/admin/pagination"
import { Button } from "../../components/ui/button"
import { api, ApiError } from "../../lib/api"
import { useBackToList } from "../../lib/use-back-to-list"
import { ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { ContactHistorySection } from "./detail/history"
import { type SenderDetail, type RecipientDetail, type HistoryResp, waHref } from "./detail/types"
import { UnarchivePanel } from "./detail/unarchive-panel"
import { RecipientForm } from "./penerima"
import { SenderForm } from "./pengirim"
import { ContactDialog, ErasePanel, RiskChip } from "./shared"

export function PengirimDetailPage() {
  const backToList = useBackToList()
  const { id } = useParams({ strict: false }) as { id: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  const [sender, setSender] = useState<SenderDetail | null>(null)
  const [history, setHistory] = useState<HistoryResp | null>(null)
  const [page, setPage] = useState(1)
  const [loadedKey, setLoadedKey] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [histError, setHistError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const gen = useRef(0)
  const activeKey = `${id}:${page}`
  const loading = loadedKey !== activeKey && !error

  const load = useCallback((targetPage: number) => {
    const mine = ++gen.current
    const key = `${id}:${targetPage}`
    Promise.all([
      api<{ item: SenderDetail }>(`/contacts/senders/${id}`),
      api<HistoryResp>(`/contacts/senders/${id}/shipments?page=${targetPage}&limit=${DEFAULT_PAGE_SIZE}`),
    ])
      .then(([c, h]) => {
        if (mine !== gen.current) return
        setError(null)
        setHistError(null)
        setSender(c.item)
        setHistory(h)
        setLoadedKey(key)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        const msg = e instanceof ApiError ? e.body.message : "Data pengirim tidak dapat dimuat."
        setError(msg)
        setHistError(msg)
        setLoadedKey(key)
      })
  }, [id])

  useEffect(() => {
    load(page)
    const g = gen
    return () => { g.current++ }
  }, [load, page])

  if (error && !sender) {
    return (
      <div>
        <PageTitle title="Detail Pengirim" />
        <ErrorState message={error} onRetry={() => load(page)} />
      </div>
    )
  }
  if (!sender) {
    return (
      <div>
        <PageTitle title="Detail Pengirim" />
        <LoadingState label="Memuat profil pengirim" rows={4} />
      </div>
    )
  }

  const wa = waHref(sender.true_phone)
  // The server empties the phone of an erased contact (`Hapus Data Pribadi`): nothing to edit, call or send from.
  const erased = !sender.true_phone
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex items-center">
        <Link to="/kontak/pengirim" onClick={backToList} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-slate-900 md:min-h-8">
          <ArrowLeftIcon aria-hidden className="size-4" /> Kembali ke Data Pengirim
        </Link>
      </div>
      <PageTitle
        title={sender.display_brand_name ?? sender.true_name}
        description={sender.sender_kind === "reseller_dropship" ? `Dropship · Pengirim asli: ${sender.true_name}` : "Pengirim Umum"}
      >
        {erased ? null : (
          <>
            <Button variant="outline" onClick={() => setEditing(true)}>
              <PencilIcon aria-hidden /> Ubah Data
            </Button>
            <LinkButton to="/kasir" search={{ pengirim: sender.id } as never}>
              <PlusIcon aria-hidden data-icon="inline-start" /> Buat Kiriman
            </LinkButton>
          </>
        )}
      </PageTitle>

      <Panel className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-1.5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-950">{sender.true_name}</span>
            {sender.sender_kind === "reseller_dropship" ? <StatusBadge tone="primary">Dropship</StatusBadge> : <StatusBadge tone="muted">Umum</StatusBadge>}
            {sender.is_archived === 1 ? <StatusBadge tone="muted">Diarsipkan</StatusBadge> : null}
            {erased ? null : sender.wa_verified_at ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-safe">
                <CheckIcon aria-hidden className="size-3.5" /> WA terverifikasi
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">WA belum diverifikasi</span>
            )}
          </div>
          <p className="text-muted-foreground tabular-nums">
            WhatsApp: <span className="font-medium text-slate-800">{sender.true_phone || "—"}</span>
            {sender.display_brand_phone ? ` · HP label: ${sender.display_brand_phone}` : ""}
          </p>
          {sender.true_street || sender.true_area_label ? (
            <p className="flex items-start gap-1.5 text-muted-foreground">
              <MapPinIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{[sender.true_street, sender.true_area_label, sender.true_postal_code].filter(Boolean).join(", ")}</span>
            </p>
          ) : null}
        </div>
        {wa ? (
          <AnchorButton variant="outline" href={wa} target="_blank" rel="noopener noreferrer" className="shrink-0">
            <MessageCircleIcon aria-hidden className="text-safe" /> Chat WhatsApp
          </AnchorButton>
        ) : null}
      </Panel>

      {owner && sender.is_archived === 1 && !erased ? <UnarchivePanel kind="senders" id={sender.id} onDone={() => load(page)} /> : null}

      <ContactHistorySection
        kind="sender"
        id={sender.id}
        canSend={!erased}
        onPageChange={setPage}
        history={history}
        loading={loading}
        error={histError}
        onRetry={() => load(page)}
      />

      {owner && sender.is_archived === 1 ? <ErasePanel kind="senders" id={sender.id} erased={erased} onErased={() => load(page)} /> : null}

      <ContactDialog
        open={editing}
        onOpenChange={(o) => !o && setEditing(false)}
        title="Ubah Pengirim"
        description="Perbarui data pengirim."
      >
        <SenderForm
          key={sender.id}
          sender={sender}
          owner={owner && sender.is_archived === 0}
          onSaved={() => {
            setEditing(false)
            load(page)
          }}
          onCancel={() => setEditing(false)}
          onVerified={() => load(page)}
        />
      </ContactDialog>
    </div>
  )
}

export function PenerimaDetailPage() {
  const backToList = useBackToList()
  const { id } = useParams({ strict: false }) as { id: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  const [recipient, setRecipient] = useState<RecipientDetail | null>(null)
  const [history, setHistory] = useState<HistoryResp | null>(null)
  const [page, setPage] = useState(1)
  const [loadedKey, setLoadedKey] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [histError, setHistError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const gen = useRef(0)
  const activeKey = `${id}:${page}`
  const loading = loadedKey !== activeKey && !error

  const load = useCallback((targetPage: number) => {
    const mine = ++gen.current
    const key = `${id}:${targetPage}`
    Promise.all([
      api<{ item: RecipientDetail }>(`/contacts/recipients/${id}`),
      api<HistoryResp>(`/contacts/recipients/${id}/shipments?page=${targetPage}&limit=${DEFAULT_PAGE_SIZE}`),
    ])
      .then(([c, h]) => {
        if (mine !== gen.current) return
        setError(null)
        setHistError(null)
        setRecipient(c.item)
        setHistory(h)
        setLoadedKey(key)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        const msg = e instanceof ApiError ? e.body.message : "Data penerima tidak dapat dimuat."
        setError(msg)
        setHistError(msg)
        setLoadedKey(key)
      })
  }, [id])

  useEffect(() => {
    load(page)
    const g = gen
    return () => { g.current++ }
  }, [load, page])

  if (error && !recipient) {
    return (
      <div>
        <PageTitle title="Detail Penerima" />
        <ErrorState message={error} onRetry={() => load(page)} />
      </div>
    )
  }
  if (!recipient) {
    return (
      <div>
        <PageTitle title="Detail Penerima" />
        <LoadingState label="Memuat profil penerima" rows={4} />
      </div>
    )
  }

  const wa = waHref(recipient.phone)
  // The server empties the phone of an erased contact (`Hapus Data Pribadi`): nothing to edit, call or send to.
  const erased = !recipient.phone
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex items-center">
        <Link to="/kontak/penerima" onClick={backToList} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-slate-900 md:min-h-8">
          <ArrowLeftIcon aria-hidden className="size-4" /> Kembali ke Data Penerima
        </Link>
      </div>
      <PageTitle
        title={recipient.name}
        description={[recipient.subdistrict_name, recipient.postal_code].filter(Boolean).join(" ") || "Buku alamat penerima"}
      >
        {erased ? null : (
          <>
            <Button variant="outline" onClick={() => setEditing(true)}>
              <PencilIcon aria-hidden /> Ubah Data
            </Button>
            <LinkButton to="/kasir" search={{ penerima: recipient.id } as never}>
              <PlusIcon aria-hidden data-icon="inline-start" /> Buat Kiriman
            </LinkButton>
          </>
        )}
      </PageTitle>

      <Panel className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-1.5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-950">{recipient.name}</span>
            <RiskChip badge={recipient.risk.badge} delivered={recipient.cod_delivered_count} rts={recipient.cod_rts_count} rtsBps={recipient.risk.rtsBps} />
            {recipient.is_archived === 1 ? <StatusBadge tone="muted">Diarsipkan</StatusBadge> : null}
          </div>
          <p className="text-muted-foreground tabular-nums">
            No. HP: <span className="font-medium text-slate-800">{recipient.phone || "—"}</span>
          </p>
          {erased ? null : <p className="flex items-start gap-1.5 text-muted-foreground">
            <MapPinIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              {recipient.street_address}
              {recipient.subdistrict_name ? `, ${recipient.subdistrict_name}` : ""}
              {recipient.postal_code ? ` ${recipient.postal_code}` : ""}
              {recipient.address_note ? ` (Patokan: ${recipient.address_note})` : ""}
            </span>
          </p>}
        </div>
        {wa ? (
          <AnchorButton variant="outline" href={wa} target="_blank" rel="noopener noreferrer" className="shrink-0">
            <MessageCircleIcon aria-hidden className="text-safe" /> Chat WhatsApp
          </AnchorButton>
        ) : null}
      </Panel>

      {owner && recipient.is_archived === 1 && !erased ? <UnarchivePanel kind="recipients" id={recipient.id} onDone={() => load(page)} /> : null}

      <ContactHistorySection
        kind="recipient"
        id={recipient.id}
        canSend={!erased}
        onPageChange={setPage}
        history={history}
        loading={loading}
        error={histError}
        onRetry={() => load(page)}
      />

      {owner && recipient.is_archived === 1 ? <ErasePanel kind="recipients" id={recipient.id} erased={erased} onErased={() => load(page)} /> : null}

      <ContactDialog
        open={editing}
        onOpenChange={(o) => !o && setEditing(false)}
        title="Ubah Penerima"
        description="Perbarui alamat atau nomor HP penerima."
      >
        <RecipientForm
          key={recipient.id}
          recipient={recipient}
          canArchive={owner && recipient.is_archived === 0}
          onSaved={() => {
            setEditing(false)
            load(page)
          }}
          onCancel={() => setEditing(false)}
        />
      </ContactDialog>
    </div>
  )
}
