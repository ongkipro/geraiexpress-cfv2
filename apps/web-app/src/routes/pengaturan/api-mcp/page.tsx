import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Code2Icon, CopyIcon, ExternalLinkIcon, KeyRoundIcon } from "lucide-react"
import { Button } from "../../../components/ui/button"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../../components/ui/alert-dialog"
import { AnchorButton, LinkButton } from "../../../components/admin/link-button"
import { DataTableShell } from "../../../components/admin/data-table"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import { rp } from "../../kasir/quote-panel"
import { TextField } from "../../../components/auth/text-field"
import { ErrorState, LoadingState } from "../../../shell/states"
import { useWorkspace } from "../../../shell/workspace"
import { readSettingsCache, saveFailed, saveOk, SettingsLayout, writeSettingsCache } from "../index/shared"
import { CheckboxField, CopyField, EmptyState, SectionCard } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"

// Pengaturan › API & MCP (spec 08 §2, visual 08 §2.3): keys table, `Buat Kunci` (the token is shown once), revoke with
// a confirm naming the key, links to the API reference and the MCP endpoint.
interface Key { id: string; name: string; token_prefix: string; scopes: string[]; daily_issue_cap_idr: number | null; created_at: number; last_used_at: number | null; revoked_at: number | null }
interface NewKey { id: string; name: string; token: string }
const SCOPE_LABEL: Record<string, string> = {
  "rates:read": "Cek tarif",
  "shipments:draft": "Buat draf INV",
  "tracking:read": "Lihat status kiriman",
  "contacts:read": "Lihat kontak",
  "contacts:write": "Tambah/ubah kontak",
  "shipments:issue": "Terbitkan resi",
  "finance:read": "Lihat biaya, laba, dan saldo",
  "finance:sync": "Sinkronkan keuangan",
}
function ScopeList({ k }: { k: Key }) {
  return (
    <span className="flex flex-wrap gap-1">
      {k.scopes.map((s) => <span key={s} className="rounded-full border border-slate-200 bg-white px-2 py-px text-xs text-slate-700">{SCOPE_SHORT[s] ?? s}</span>)}
      {k.daily_issue_cap_idr ? <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-px text-xs text-slate-700 tabular-nums">batas {rp(k.daily_issue_cap_idr)}/hari</span> : null}
    </span>
  )
}
const SCOPE_SHORT: Record<string, string> = { "rates:read": "Cek tarif", "shipments:draft": "Draf INV", "tracking:read": "Status kiriman", "contacts:read": "Lihat kontak", "contacts:write": "Ubah kontak", "shipments:issue": "Terbitkan resi", "finance:read": "Lihat keuangan", "finance:sync": "Sinkron keuangan" }
const SCOPE_HINT: Record<string, string> = {
  "rates:read": "Ongkir semua ekspedisi aktif.",
  "shipments:draft": "Disarankan untuk toko online.",
  "tracking:read": "Termasuk nama pengirim dan penerima, tanpa nomor HP dan alamat.",
  "contacts:read": "Daftar pengirim dan penerima.",
  "shipments:issue": "Memakai saldo Mengantar; wajib batas harian.",
  "finance:sync": "Tarik ulang data keuangan.",
}
const when = (ms: number | null) => (ms ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) + " WIB" : "Belum pernah")

/** Off until Super Admin turns it on (DEC-392); an old link says so instead of showing a form that is refused. */
export function ApiMcpPage() {
  if (useWorkspace().hints.api !== true)
    return (
      <SettingsLayout title="API & MCP">
        <SectionCard icon={Code2Icon} title="API & MCP">
          <EmptyState
            icon={Code2Icon}
            title="API belum aktif"
            body="Hubungi tim GeraiExpress lewat menu Bantuan bila gerai Anda perlu menghubungkan toko online atau asisten AI."
            action={<LinkButton to="/bantuan" variant="outline">Buka Bantuan</LinkButton>}
          />
        </SectionCard>
      </SettingsLayout>
    )
  return <ApiKeys />
}

function ApiKeys() {
  const w = useWorkspace()
  const cacheKey = `api-keys:${w.tenant.id}`
  const [d, setD] = useState<{ items: Key[]; scopes: string[] } | null>(() => readSettingsCache<{ items: Key[]; scopes: string[] }>(cacheKey))
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<NewKey | null>(null)
  const createdCard = useRef<HTMLDivElement>(null)
  // The card stands above the form that made it: shown once, so it must be in view.
  useEffect(() => {
    createdCard.current?.scrollIntoView({ block: "center" })
    createdCard.current?.focus({ preventScroll: true })
  }, [created])
  const [confirm, setConfirmState] = useState<string | null>(null)
  const [revokeErr, setRevokeErr] = useState<string | null>(null)
  const [revoking, setRevoking] = useState(false)
  const gen = useRef(0)
  const setConfirm = (id: string | null) => {
    setRevokeErr(null)
    setConfirmState(id)
  }
  const load = useCallback(() => {
    const mine = ++gen.current
    api<{ items: Key[]; scopes: string[] }>("/api-keys")
      .then((x) => {
        if (mine !== gen.current) return
        writeSettingsCache(cacheKey, x)
        setError(null)
        setD(x)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        if (!readSettingsCache(cacheKey)) setError(e instanceof ApiError ? e.body.message : "Kunci API tidak dapat dimuat.")
      })
  }, [cacheKey])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  async function revoke(k: Key) {
    if (revoking) return
    setRevoking(true)
    try {
      await api(`/api-keys/${k.id}/revoke`, { body: {} })
      saveOk(`Kunci ${k.name} dicabut. Integrasi yang memakainya langsung berhenti.`)
      setCreated((x) => (x?.id === k.id ? null : x))
      setConfirm(null)
      load()
    } catch (e) {
      // Shown inside the still-open dialog (Sol R1 #1): the page notice would sit behind the modal.
      setRevokeErr(e instanceof ApiError ? e.body.message : "Gagal mencabut kunci.")
    } finally {
      setRevoking(false)
    }
  }
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  if (error) return <SettingsLayout title="API & MCP"><ErrorState message={error} onRetry={load} /></SettingsLayout>
  if (!d) return <SettingsLayout title="API & MCP"><LoadingState label="Memuat kunci API" /></SettingsLayout>
  const live = d.items.filter((k) => !k.revoked_at)
  const confirmed = live.find((k) => k.id === confirm) ?? null
  return (
    <SettingsLayout title="API & MCP" description="Hubungkan toko online, bot WhatsApp, atau asisten AI ke gerai Anda.">
      <SectionCard icon={Code2Icon} title="Alamat integrasi" description="Berikan alamat ini bersama kunci API kepada pengembang integrasi.">
        <div className="flex flex-col gap-4">
          <CopyField label="REST API (OpenAPI v1)" value={`${origin}/api/v1`} action={<AnchorButton variant="outline" href="/api/v1/docs" target="_blank" rel="noopener">Dokumentasi <ExternalLinkIcon aria-hidden /></AnchorButton>} />
          <CopyField label="MCP Server" value={`${origin}/mcp`} />
        </div>
      </SectionCard>
      {created ? (
        <div ref={createdCard} tabIndex={-1} role="group" aria-label={`Kunci ${created.name} dibuat`} className="rounded-xl outline-none">
          <SectionCard icon={KeyRoundIcon} title={`Kunci ${created.name} dibuat`} description="Salin sekarang. Kunci ini hanya ditampilkan sekali dan tidak bisa dilihat lagi." className="border-primary/50">
            <div className="flex flex-col gap-3">
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-sm break-all" aria-label="Kunci API baru">{created.token}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void navigator.clipboard?.writeText(created.token)?.then(() => saveOk("Kunci disalin.")).catch(() => saveFailed("Gagal menyalin kunci. Salin manual dari kotaknya."))}><CopyIcon aria-hidden /> Salin Kunci</Button>
                <Button variant="ghost" onClick={() => setCreated(null)}>Sudah Saya Simpan</Button>
              </div>
            </div>
          </SectionCard>
        </div>
      ) : null}
      <CreateKey scopes={d.scopes} onCreated={(x) => { setCreated(x); load() }} />
      <SectionCard icon={KeyRoundIcon} title="Kunci aktif" description={<span className="tabular-nums">{live.length} kunci</span>} flush>
        {live.length === 0 ? (
          <EmptyState
            icon={KeyRoundIcon}
            title="Belum ada kunci aktif"
          />
        ) : (
          <DataTableShell
            bare
            caption="Kunci API aktif"
            rows={live}
            rowKey={(k) => k.id}
            columns={[
              { key: "nama", header: "Nama", wrap: true, cell: (k) => <span className="flex flex-col"><span className="font-medium">{k.name}</span><span className="font-mono text-xs text-muted-foreground">{k.token_prefix}…</span></span> },
              { key: "izin", header: "Izin", cell: (k) => <ScopeList k={k} /> },
              { key: "pakai", header: "Terakhir dipakai", className: "whitespace-normal", cell: (k) => <span className="text-muted-foreground">{when(k.last_used_at)}</span> },
              { key: "aksi", header: <span className="sr-only">Aksi</span>, align: "right", cell: (k) => <Button variant="outline" size="sm" onClick={() => setConfirm(k.id)}>Cabut</Button> },
            ]}
            mobile={(k) => (
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex flex-col"><span className="font-medium">{k.name}</span><span className="font-mono text-xs text-muted-foreground">{k.token_prefix}…</span></span>
                  <Button variant="outline" size="sm" onClick={() => setConfirm(k.id)}>Cabut</Button>
                </div>
                <ScopeList k={k} />
                <span className="text-xs text-muted-foreground">Terakhir dipakai: {when(k.last_used_at)}</span>
              </div>
            )}
          />
        )}
      </SectionCard>
      <AlertDialog open={!!confirmed} onOpenChange={(o) => !o && !revoking && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut kunci {confirmed?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Integrasi yang memakainya langsung berhenti.</AlertDialogDescription>
          </AlertDialogHeader>
          {revokeErr ? <FormAlert>{revokeErr}</FormAlert> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={revoking} onClick={() => confirmed && revoke(confirmed)}>{revoking ? "Mencabut…" : "Ya, Cabut Kunci"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsLayout>
  )
}

function CreateKey({ scopes, onCreated }: { scopes: string[]; onCreated: (x: NewKey) => void }) {
  const [name, setName] = useState("")
  const [picked, setPicked] = useState<Set<string>>(new Set(["rates:read", "shipments:draft", "tracking:read"]))
  const [cap, setCap] = useState("")
  const [password, setPassword] = useState("")
  const [fields, setFields] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)
  const issue = picked.has("shipments:issue")
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setFields({})
    try {
      const r = await api<{ id: string; token: string }>("/api-keys", { body: { name, scopes: [...picked], dailyIssueCapIdr: issue ? Number(cap.replace(/\D/g, "")) : null, password } })
      onCreated({ id: r.id, name, token: r.token })
      setName("")
      setPassword("")
    } catch (err) {
      setFields(err instanceof ApiError ? { ...(err.body.field_errors ?? {}), form: err.body.message } : { form: "Gagal membuat kunci." })
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard icon={KeyRoundIcon} title="Buat kunci baru" description="Satu kunci per integrasi agar mudah dicabut.">
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field className="sm:max-w-md" data-invalid={fields.name ? true : undefined}><FieldLabel htmlFor="key-name">Nama kunci</FieldLabel><Input id="key-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Toko Shopify Nisa" />{fields.name ? <FieldError>{fields.name}</FieldError> : null}</Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Izin</legend>
            <div className="grid gap-2 @sm:grid-cols-2">
              {scopes.map((s) => (
                <CheckboxField key={s} align="start" className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 hover:border-primary/40 hover:bg-brand-tint/50 has-data-checked:border-primary has-data-checked:bg-brand-tint/70 md:py-2.5" checked={picked.has(s)} onCheckedChange={(on) => setPicked((p) => { const n = new Set(p); if (on) n.add(s); else n.delete(s); return n })}>
                  <span className="flex flex-col gap-0.5"><span className="font-medium">{SCOPE_LABEL[s] ?? s}</span>{SCOPE_HINT[s] ? <span className="text-xs text-muted-foreground">{SCOPE_HINT[s]}</span> : null}</span>
                </CheckboxField>
              ))}
            </div>
            {fields.scopes ? <FieldError>{fields.scopes}</FieldError> : <FieldDescription>Pencatatan pembayaran di loket tidak pernah bisa lewat API.</FieldDescription>}
          </fieldset>
          {issue ? (
            <Field data-invalid={fields.dailyIssueCapIdr ? true : undefined}><FieldLabel htmlFor="key-cap">Batas nilai kiriman per hari (Rp)</FieldLabel><Input id="key-cap" inputMode="numeric" className="w-48 tabular-nums" value={cap} onChange={(e) => setCap(e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")).toLocaleString("id-ID") : "")} />{fields.dailyIssueCapIdr ? <FieldError>{fields.dailyIssueCapIdr}</FieldError> : <FieldDescription>Wajib untuk izin terbitkan resi.</FieldDescription>}</Field>
          ) : null}
          <div className="sm:max-w-md"><TextField label="Kata sandi GeraiExpress Anda" name="password" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={setPassword} error={fields.password} hint="Untuk memastikan kunci ini dari Anda." required /></div>
          {fields.form && !Object.keys(fields).some((k) => k !== "form") ? <FormAlert>{fields.form}</FormAlert> : null}
          <div><Button type="submit" disabled={pending || !name.trim() || !password}>{pending ? "Membuat…" : "Buat Kunci"}</Button></div>
        </form>
    </SectionCard>
  )
}
