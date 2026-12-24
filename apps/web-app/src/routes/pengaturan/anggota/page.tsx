import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Button } from "../../../components/ui/button"
import { HandCoinsIcon, MailIcon, UserPlusIcon, UsersIcon } from "lucide-react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../../components/ui/alert-dialog"
import { DataTableShell } from "../../../components/admin/data-table"
import { SectionCard, StatusBadge, ToggleRow } from "../../../components/admin/page"
import { Field, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import { ErrorState, LoadingState } from "../../../shell/states"
import { useWorkspace } from "../../../shell/workspace"
import { Notice, readSettingsCache, saveFailed, saveOk, SettingsLayout, writeSettingsCache, type SettingsView } from "../index/shared"

// Pengaturan › Anggota (visual 08 §2.3): members, invite a Kasir by email, revoke with a confirm that names the
// person (danger zone rule), and the instant switch `Kasir boleh bayar COD` (spec 03 §1.2) in its own card.
interface Member { id: string; name: string; email: string; role: "gerai_admin" | "cashier"; created_at: number; last_seen_at: number | null }
interface Invite { email: string; expires_at: number }
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("")
const when = (ms: number | null) => (ms ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) : "Belum pernah")

export function AnggotaPage() {
  const w = useWorkspace()
  const membersKey = `members:${w.tenant.id}`
  const settingsKey = `settings:${w.tenant.id}`
  const [data, setData] = useState<{ members: Member[]; invitations: Invite[] } | null>(() => readSettingsCache<{ members: Member[]; invitations: Invite[] }>(membersKey))
  const [mayPay, setMayPay] = useState<boolean | null>(() => readSettingsCache<SettingsView>(settingsKey)?.cashierMayPay ?? null)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [email, setEmail] = useState("")
  const [inviteErr, setInviteErr] = useState<string | null>(null)
  const [confirm, setConfirmState] = useState<Member | null>(null)
  const [cancelInv, setCancelInv] = useState<Invite | null>(null)
  const [revokeErr, setRevokeErr] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const [toggling, setToggling] = useState(false)
  const gen = useRef(0)
  const setConfirm = (m: Member | null) => {
    setRevokeErr(null)
    setConfirmState(m)
  }
  const load = useCallback(() => {
    const mine = ++gen.current
    Promise.all([api<{ members: Member[]; invitations: Invite[] }>("/members"), api<SettingsView>("/settings")])
      .then(([m, s]) => {
        if (mine !== gen.current) return
        writeSettingsCache(membersKey, m)
        writeSettingsCache(settingsKey, s)
        setError(null)
        setData(m)
        setMayPay(s.cashierMayPay)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        if (!readSettingsCache(membersKey)) setError(e instanceof ApiError ? e.body.message : "Anggota tidak dapat dimuat.")
      })
  }, [membersKey, settingsKey])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  async function invite(e: FormEvent) {
    e.preventDefault()
    if (inviting) return
    setInviting(true)
    setInviteErr(null)
    try {
      await api("/members/invitations", { body: { email } })
      setEmail("")
      const text = "Undangan terkirim. Berlaku 7 hari."
      setMsg({ tone: "safe", text })
      saveOk(text)
      load()
    } catch (err) {
      setInviteErr(err instanceof ApiError ? err.body.message : "Gagal mengirim undangan.")
    } finally {
      setInviting(false)
    }
  }
  async function revoke(m: Member) {
    if (revoking) return
    setRevoking(true)
    try {
      await api(`/members/${m.id}/revoke`, { body: {} })
      const text = `Akses ${m.name} dicabut.`
      setMsg({ tone: "safe", text })
      saveOk(text)
      setConfirm(null)
      load()
    } catch (err) {
      // Shown inside the still-open dialog (Sol R1 #1): the page notice would sit behind the modal.
      setRevokeErr(err instanceof ApiError ? err.body.message : "Gagal mencabut akses.")
    } finally {
      setRevoking(false)
    }
  }
  async function cancelInvite(i: Invite) {
    if (revoking) return
    setRevoking(true)
    setRevokeErr(null)
    try {
      await api("/members/invitations/cancel", { body: { email: i.email } })
      const text = `Undangan untuk ${i.email} dibatalkan.`
      setMsg({ tone: "safe", text })
      saveOk(text)
      setCancelInv(null)
      load()
    } catch (err) {
      setRevokeErr(err instanceof ApiError ? err.body.message : "Gagal membatalkan undangan.")
      // The invitation may just have been accepted or have expired: the list behind the dialog then shows it.
      load()
    } finally {
      setRevoking(false)
    }
  }
  async function togglePay(v: boolean) {
    if (toggling) return
    setToggling(true)
    setMayPay(v)
    try {
      await api("/settings/cashier-payout", { body: { enabled: v } })
      const cached = readSettingsCache<SettingsView>(settingsKey)
      if (cached) writeSettingsCache(settingsKey, { ...cached, cashierMayPay: v })
      const text = v ? "Kasir sekarang boleh membayar COD ke pengirim." : "Hanya pemilik yang boleh membayar COD ke pengirim."
      setMsg({ tone: "safe", text })
      saveOk(text)
    } catch {
      setMayPay(!v)
      setMsg({ tone: "danger", text: "Gagal menyimpan." })
      saveFailed("Gagal menyimpan.")
    } finally {
      setToggling(false)
    }
  }
  if (error) return <SettingsLayout title="Anggota"><ErrorState message={error} onRetry={load} /></SettingsLayout>
  if (!data) return <SettingsLayout title="Anggota"><LoadingState label="Memuat anggota" /></SettingsLayout>
  type Row = { kind: "member"; key: string; member: Member } | { kind: "invite"; key: string; invite: Invite }
  const rows: Row[] = [
    ...data.members.map((member): Row => ({ kind: "member", key: `m-${member.id}`, member })),
    ...data.invitations.map((invite): Row => ({ kind: "invite", key: `i-${invite.email}`, invite })),
  ]
  return (
    <SettingsLayout title="Anggota" description="Pemilik dan kasir yang bisa masuk ke gerai ini.">
      <SectionCard icon={UsersIcon} title="Daftar anggota" description={<span className="tabular-nums">{data.members.length} anggota{data.invitations.length ? ` · ${data.invitations.length} undangan` : ""}</span>} flush>
        <DataTableShell
          bare
          caption="Daftar anggota dan undangan"
          rows={rows}
          rowKey={(r) => r.key}
          columns={[
            {
              key: "anggota",
              header: "Anggota",
              wrap: true,
              cell: (r) =>
                r.kind === "member" ? (
                  <div className="flex min-w-52 items-center gap-3">
                    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-tint text-xs font-semibold text-primary">{initials(r.member.name)}</span>
                    <span className="flex min-w-0 flex-col">
                      <span className="font-medium text-slate-950">{r.member.name}</span>
                      <span className="text-xs break-words text-muted-foreground">{r.member.email}</span>
                    </span>
                  </div>
                ) : (
                  <div className="flex min-w-52 items-center gap-3">
                    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full border border-dashed border-slate-300 text-xs font-semibold text-slate-500">@</span>
                    <span className="flex min-w-0 flex-col">
                      <span className="font-medium break-words text-slate-700">{r.invite.email}</span>
                      <span className="text-xs text-muted-foreground">Menunggu diterima</span>
                    </span>
                  </div>
                ),
            },
            {
              key: "peran",
              header: "Peran",
              cell: (r) =>
                r.kind === "member" ? (
                  <StatusBadge tone={r.member.role === "gerai_admin" ? "primary" : "muted"}>{r.member.role === "gerai_admin" ? "Pemilik" : "Kasir"}</StatusBadge>
                ) : (
                  <StatusBadge tone="warn">Kasir (undangan)</StatusBadge>
                ),
            },
            {
              key: "aktivitas",
              header: "Aktivitas",
              wide: true,
              cell: (r) => (
                <span className="flex flex-col text-xs text-muted-foreground tabular-nums">
                  <span>{r.kind === "member" ? "Terakhir aktif" : "Berlaku sampai"}</span>
                  <span className="text-slate-700">{when(r.kind === "member" ? r.member.last_seen_at : r.invite.expires_at)}</span>
                </span>
              ),
            },
            {
              key: "aksi",
              header: <span className="sr-only">Aksi</span>,
              align: "right",
              cell: (r) =>
                r.kind === "member" ? (
                  r.member.role === "cashier" ? (
                    <Button variant="outline" size="sm" onClick={() => setConfirm(r.member)}>Cabut Akses</Button>
                  ) : null
                ) : (
                  <Button variant="outline" size="sm" aria-label={`Batalkan undangan ${r.invite.email}`} onClick={() => { setRevokeErr(null); setCancelInv(r.invite) }}>Batalkan</Button>
                ),
            },
          ]}
          mobile={(r) =>
            r.kind === "member" ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-start gap-3">
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-tint text-xs font-semibold text-primary">{initials(r.member.name)}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-medium break-words text-slate-950">{r.member.name}</span>
                    <span className="text-xs break-all text-muted-foreground">{r.member.email}</span>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <StatusBadge tone={r.member.role === "gerai_admin" ? "primary" : "muted"}>{r.member.role === "gerai_admin" ? "Pemilik" : "Kasir"}</StatusBadge>
                      <span className="text-xs text-muted-foreground tabular-nums">Aktif: {when(r.member.last_seen_at)}</span>
                    </div>
                  </div>
                </div>
                {r.member.role === "cashier" ? (
                  <div className="flex justify-end pl-12">
                    <Button variant="outline" size="sm" onClick={() => setConfirm(r.member)}>Cabut Akses</Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-start gap-3">
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full border border-dashed border-slate-300 text-xs font-semibold text-slate-500">@</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-medium break-all text-slate-700">{r.invite.email}</span>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <StatusBadge tone="warn">Kasir (undangan)</StatusBadge>
                      <span className="text-xs text-muted-foreground tabular-nums">Sampai {when(r.invite.expires_at)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex justify-end pl-12">
                  <Button variant="outline" size="sm" aria-label={`Batalkan undangan ${r.invite.email}`} onClick={() => { setRevokeErr(null); setCancelInv(r.invite) }}>Batalkan Undangan</Button>
                </div>
              </div>
            )
          }
        />
      </SectionCard>
      <SectionCard icon={UserPlusIcon} title="Undang kasir" description="Kasir menerima email berisi tautan. Undangan berlaku 7 hari.">
        <form onSubmit={invite} className="flex flex-col gap-2 sm:flex-row sm:items-start" noValidate>
          <Field className="min-w-0 flex-1" data-invalid={inviteErr ? true : undefined}>
            <FieldLabel htmlFor="inv-email" className="sr-only">Email kasir</FieldLabel>
            <Input id="inv-email" type="email" placeholder="kasir@contoh.id" value={email} onChange={(e) => setEmail(e.target.value)} />
            {inviteErr ? <FieldError>{inviteErr}</FieldError> : null}
          </Field>
          <Button type="submit" disabled={!email.trim() || inviting}><MailIcon aria-hidden /> {inviting ? "Mengirim…" : "Kirim Undangan"}</Button>
        </form>
      </SectionCard>
      <SectionCard icon={HandCoinsIcon} title="Pembayaran COD ke pengirim" description="Perubahan langsung tersimpan.">
        <ToggleRow id="cashier-pay" title="Kasir boleh bayar COD" description="Bila mati, hanya pemilik yang boleh mencairkan hak COD pengirim di loket." checked={!!mayPay} disabled={toggling} onCheckedChange={togglePay} />
      </SectionCard>
      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && !revoking && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut akses {confirm?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Kasir langsung keluar dari gerai ini dan tidak bisa masuk lagi sampai diundang ulang.</AlertDialogDescription>
          </AlertDialogHeader>
          {revokeErr ? <p role="alert" className="text-sm font-medium text-danger">{revokeErr}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={revoking} onClick={() => confirm && revoke(confirm)}>{revoking ? "Mencabut…" : "Ya, Cabut Akses"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!cancelInv} onOpenChange={(o) => !o && !revoking && setCancelInv(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Batalkan undangan {cancelInv?.email}?</AlertDialogTitle>
            <AlertDialogDescription>Tautan di email undangan langsung tidak berlaku. Anda bisa mengundang lagi kapan saja.</AlertDialogDescription>
          </AlertDialogHeader>
          {revokeErr ? <p role="alert" className="text-sm font-medium text-danger">{revokeErr}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>Kembali</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={revoking} onClick={() => cancelInv && cancelInvite(cancelInv)}>{revoking ? "Membatalkan…" : "Ya, Batalkan"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Notice msg={msg} />
    </SettingsLayout>
  )
}
