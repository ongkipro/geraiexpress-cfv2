import { useState, type FormEvent } from "react"
import { Button } from "@shared/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { DataTableShell } from "@shared/components/admin/data-table"
import { SectionCard } from "@shared/components/admin/page"
import { EmptyBlock, ErrorBlock, formatDate, HashTarget, LoadingBlock, StatusChip } from "../../components/page"
import { api, ApiError } from "../../lib/api"
import { emailLost, emailOutcome, emailState, emailTemplate, type MailRow } from "../../lib/email"
import { stepUp } from "../../lib/step-up"
import type { useApi } from "../../lib/use-api"

export interface EmailGroup { template: string; state: string; code: string | null; n: number }
interface Found { items: MailRow[]; blockedAt: number | null }
const nf = new Intl.NumberFormat("id-ID")

/** `Email 7 hari`: what was sent, by template and cause, and what happened to the mail one person asks about. */
export function EmailWeek({ mails, ready }: { mails: ReturnType<typeof useApi<{ items: EmailGroup[] }>>; ready: boolean }) {
  const { data, error, loading, reload } = mails
  return (
    <HashTarget id="email" ready={ready}>
      <SectionCard id="email-7h" title="Email 7 hari" description="Email yang dikirim sistem, menurut jenis dan hasilnya.">
        <div className="flex flex-col gap-5">
          {loading ? <LoadingBlock /> : error && !data ? <ErrorBlock message={error} onRetry={reload} /> : (
            <DataTableShell
              caption="Email 7 hari"
              rows={data?.items ?? []}
              rowKey={(r) => `${r.template}:${r.state}:${r.code}`}
              empty={<EmptyBlock title="Belum ada email dalam 7 hari." body="Email pertama tampil di sini setelah dibuat." />}
              columns={[
                { key: "jenis", header: "Jenis email", cell: (r) => <span className="font-medium">{emailTemplate(r.template)}</span> },
                { key: "hasil", header: "Hasil", cell: (r) => <StatusChip tone={emailLost(r.state, r.code) ? "danger" : r.state === "sent" ? "safe" : "muted"}>{emailState(r.state, r.code)}</StatusChip> },
                { key: "n", header: "Jumlah", align: "right", cell: (r) => nf.format(r.n) },
              ]}
            />
          )}
          <EmailCheck />
        </div>
      </SectionCard>
    </HashTarget>
  )
}

/**
 * `Cek email seseorang` and `Buka blokir alamat ini` (KONSOL-15). The address goes in the request body only: never in the
 * URL, never in the draft that waits for a TOTP step-up.
 */
function EmailCheck() {
  const [email, setEmail] = useState("")
  const [reason, setReason] = useState("")
  // `at`: the time the answer is read against ("hari ini"); `email`: the address it is about, whatever is typed now.
  const [found, setFound] = useState<(Found & { email: string; at: number }) | null>(null)
  const [released, setReleased] = useState(false)
  const [error, setError] = useState<{ field?: string; text: string } | null>(null)
  const [pending, setPending] = useState<"cari" | "buka" | null>(null)

  async function send(kind: "cari" | "buka", address: string) {
    setPending(kind)
    setError(null)
    try {
      if (kind === "buka") {
        await api("/sistem/email/buka-blokir", { body: { email: address, reason } })
        setReleased(true)
        setFound((f) => (f ? { ...f, blockedAt: null } : f))
      } else {
        // The answer about another address must never stay on screen.
        setFound(null)
        setReleased(false)
        setFound({ ...(await api<Found>("/sistem/email/cari", { body: { email: address, reason } })), email: address, at: Date.now() })
      }
    } catch (e) {
      if (e instanceof ApiError && e.body.code === "TOTP_RECENT_REQUIRED") return stepUp("/sistem#email")
      setError(e instanceof ApiError ? { field: e.body.field_errors.email, text: e.body.message } : { text: "Pemeriksaan gagal. Coba lagi." })
    } finally {
      setPending(null)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!pending) void send("cari", email.trim())
  }
  const reasonOk = reason.trim().length >= 5
  return (
    <section aria-labelledby="cek-email" className="flex flex-col gap-3 border-t border-slate-100 pt-4">
      <h3 id="cek-email" className="text-sm font-semibold text-slate-950">Cek email seseorang</h3>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" noValidate>
        <Field data-invalid={error?.field ? true : undefined}>
          <FieldLabel htmlFor="cek-email-alamat">Alamat email</FieldLabel>
          <Input id="cek-email-alamat" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} aria-invalid={error?.field ? true : undefined} />
          {error?.field ? <FieldError>{error.field}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="cek-email-alasan">Alasan (wajib, dicatat di log audit)</FieldLabel>
          <Input id="cek-email-alasan" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoComplete="off" />
          <FieldDescription>Misalnya: pemilik gerai tidak menerima kode. Jangan tulis alamat emailnya.</FieldDescription>
        </Field>
        <div className="sm:col-span-2"><Button type="submit" variant="outline" disabled={pending !== null || !email.trim() || !reasonOk}>{pending === "cari" ? "Memeriksa…" : "Cek Email"}</Button></div>
      </form>
      {error && !error.field ? <p role="alert" className="border-l-4 border-danger py-1 pl-3 text-sm font-medium text-danger">{error.text}</p> : null}
      {released ? <p role="status" className="border-l-4 border-safe py-1 pl-3 text-sm font-medium text-safe">Blokir dibuka. Minta orangnya meminta email baru.</p> : null}
      {found ? (
        <div className="flex flex-col gap-3" role="region" aria-label="Hasil cek email">
          <p className="text-sm break-all">Hasil untuk <strong>{found.email}</strong></p>
          {found.blockedAt ? (
            <div className="flex flex-col items-start gap-2 rounded-lg bg-muted px-3 py-3 text-sm">
              <p className="font-medium">Alamat ini pernah terpental dan diblokir</p>
              <p className="text-muted-foreground">Sejak {formatDate(found.blockedAt)}. Setelah dibuka, email berikutnya akan dicoba lagi. Bila terpental, alamat ini diblokir kembali. Layanan email bisa punya blokirnya sendiri yang tidak ikut terbuka.</p>
              <Button type="button" variant="outline" disabled={pending !== null || !reasonOk} onClick={() => void send("buka", found.email)}>{pending === "buka" ? "Membuka…" : "Buka blokir alamat ini"}</Button>
            </div>
          ) : null}
          {found.items.length ? (
            <ul className="flex flex-col divide-y divide-slate-100" aria-label="Email ke alamat ini">
              {found.items.map((r, i) => (
                <li key={i} className="flex flex-col gap-0.5 py-2 text-sm">
                  <span className="font-medium">{emailTemplate(r.template)}</span>
                  <span>{emailOutcome(r, found.at)}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">Dibuat {formatDate(r.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm">Tidak ada email ke alamat ini dalam 90 hari</p>}
        </div>
      ) : null}
    </section>
  )
}
