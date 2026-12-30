import { useState, type FormEvent } from "react"
import { MailIcon } from "lucide-react"
import { FormAlert } from "@shared/components/auth/auth-card"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { formatDate, HashTarget } from "../../components/page"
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
  const hasLost = (data?.items ?? []).some((r) => emailLost(r.state, r.code) && r.n > 0)
  return (
    <HashTarget id="email" ready={ready}>
      <SectionCard
        id="email-7h"
        icon={MailIcon}
        tone={hasLost ? "warn" : "primary"}
        title="Email 7 hari"
        flush
      >
        <div className="flex flex-col">
          {loading ? (
            <div className="p-4 md:p-5"><LoadingState label="Memuat ringkasan email 7 hari" /></div>
          ) : error && !data ? (
            <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div>
          ) : (
            <DataTableShell
              bare
              caption="Email 7 hari"
              rows={data?.items ?? []}
              rowKey={(r) => `${r.template}:${r.state}:${r.code}`}
              empty={<EmptyState icon={MailIcon} title="Belum ada email dalam 7 hari." body="Email pertama tampil di sini setelah dibuat." />}
              columns={[
                { key: "jenis", header: "Jenis email", wrap: true, cell: (r) => <span className="font-medium">{emailTemplate(r.template)}</span> },
                {
                  key: "hasil",
                  header: "Hasil",
                  cell: (r) => (
                    <StatusBadge tone={emailLost(r.state, r.code) ? "danger" : r.state === "sent" ? "safe" : "muted"}>
                      {emailState(r.state, r.code)}
                    </StatusBadge>
                  ),
                },
                { key: "n", header: "Jumlah", align: "right", cell: (r) => nf.format(r.n) },
              ]}
              mobile={(r) => (
                <div className="flex flex-col gap-1.5 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-slate-950">{emailTemplate(r.template)}</span>
                    <span className="shrink-0 font-semibold text-slate-950 tabular-nums">{nf.format(r.n)}</span>
                  </div>
                  <div>
                    <StatusBadge tone={emailLost(r.state, r.code) ? "danger" : r.state === "sent" ? "safe" : "muted"}>
                      {emailState(r.state, r.code)}
                    </StatusBadge>
                  </div>
                </div>
              )}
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
    <section aria-labelledby="cek-email" className="flex flex-col gap-3 border-t border-slate-100 p-4 md:p-5">
      <h3 id="cek-email" className="text-sm font-semibold text-slate-950">Cek email seseorang</h3>
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto] md:items-end" noValidate>
        <Field data-invalid={error?.field ? true : undefined}>
          <FieldLabel htmlFor="cek-email-alamat">Alamat email</FieldLabel>
          <Input id="cek-email-alamat" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} aria-invalid={error?.field ? true : undefined} aria-describedby={error?.field ? "cek-email-alamat-err" : undefined} />
        </Field>
        <Field>
          <FieldLabel htmlFor="cek-email-alasan">Alasan (min. 5 karakter, dicatat di log audit)</FieldLabel>
          <Input id="cek-email-alasan" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoComplete="off" aria-describedby="cek-email-alasan-hint" />
        </Field>
        <Button type="submit" variant="outline" disabled={pending !== null || !email.trim() || !reasonOk}>
          {pending === "cari" ? "Memeriksa…" : "Cek Email"}
        </Button>
        {error?.field ? <FieldError id="cek-email-alamat-err" className="md:col-span-3">{error.field}</FieldError> : null}
        <FieldDescription id="cek-email-alasan-hint" className="md:col-span-3">Misalnya: pemilik gerai tidak menerima kode. Jangan tulis alamat emailnya.</FieldDescription>
      </form>
      {error && !error.field ? <FormAlert tone="danger">{error.text}</FormAlert> : null}
      {released ? <FormAlert tone="safe">Blokir dibuka. Minta orangnya meminta email baru.</FormAlert> : null}
      {found ? (
        <div className="flex flex-col gap-3" role="region" aria-label="Hasil cek email">
          <p className="text-sm break-all">Hasil untuk <strong>{found.email}</strong></p>
          {found.blockedAt ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-warn/40 bg-warn-bg/50 px-3.5 py-3 text-sm">
              <p className="font-medium text-slate-950">Alamat ini pernah terpental dan diblokir</p>
              <p className="text-slate-700">Sejak {formatDate(found.blockedAt)}. Setelah dibuka, email berikutnya akan dicoba lagi. Bila terpental, alamat ini diblokir kembali. Layanan email bisa punya blokirnya sendiri yang tidak ikut terbuka.</p>
              <Button type="button" variant="outline" disabled={pending !== null || !reasonOk} onClick={() => void send("buka", found.email)}>
                {pending === "buka" ? "Membuka…" : "Buka blokir alamat ini"}
              </Button>
            </div>
          ) : null}
          {found.items.length ? (
            <ul className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white" aria-label="Email ke alamat ini">
              {found.items.map((r, i) => (
                <li key={i} className="flex flex-col gap-0.5 px-3.5 py-2.5 text-sm">
                  <span className="font-medium text-slate-950">{emailTemplate(r.template)}</span>
                  <span>{emailOutcome(r, found.at)}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">Dibuat {formatDate(r.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={MailIcon} title="Tidak ada email ke alamat ini dalam 90 hari" />}
        </div>
      ) : null}
    </section>
  )
}
