import { DataTableShell } from "@shared/components/admin/data-table"
import { ErrorBlock, LoadingBlock, ReloadButton, Section, StatusChip } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { useApi } from "../../lib/use-api"

interface AdminRow { user_id: string; name: string; email: string; totp_state: string; status: string; risk_review: number }

function AdminActions({ a, onDone }: { a: AdminRow; onDone: () => void }) {
  const target = `${a.name} (${a.email})`
  const id = encodeURIComponent(a.user_id)
  if (a.status !== "active") return <ReasonAction label="Aktifkan kembali" confirmLabel="Aktifkan" variant="outline" path="/admins" extra={{ email: a.email }} onDone={onDone} target={target} hint="Akses konsol dibuka lagi dengan TOTP dan izin radar risiko yang terakhir berlaku." />
  return (
    <span className="flex flex-wrap gap-2">
      <ReasonAction label="Reset TOTP" confirmLabel="Reset TOTP" variant="outline" path={`/admins/${id}/totp-reset`} onDone={onDone} target={target} hint="Gunakan bila admin ini kehilangan HP dan kode pemulihannya. Sesi konsolnya berakhir, kode pemulihannya dihapus, dan ia mendaftarkan TOTP baru saat masuk lagi." />
      <ReasonAction label={a.risk_review ? "Cabut radar risiko" : "Izinkan radar risiko"} confirmLabel={a.risk_review ? "Cabut izin" : "Beri izin"} variant="outline" path={`/sistem/admin/${id}/risk-review`} extra={{ enabled: !a.risk_review }} onDone={onDone} target={target} hint="Radar Risiko COD menampilkan riwayat penerima COD lintas gerai." />
      <ReasonAction label="Cabut akses" confirmLabel="Ya, cabut akses" variant="destructive" path={`/admins/${id}/disable`} onDone={onDone} target={target} hint="Admin ini langsung keluar dari konsol dan tidak bisa masuk lagi sampai diaktifkan kembali. Akun gerainya, bila ada, tidak berubah." />
    </span>
  )
}

export function Admins() {
  const { data, error, loading, reload } = useApi<{ items: AdminRow[]; me: string }>("/sistem/admin")
  if (loading) return <LoadingBlock />
  if (error || !data) return <ErrorBlock message={error ?? "Gagal memuat."} onRetry={reload} />
  return (
    <Section
      title="Daftar Super Admin"
      aside={
        <span className="flex flex-wrap gap-2">
          <ReloadButton size="sm" onClick={reload} />
          <ReasonAction
            label="Tambah Admin"
            confirmLabel="Beri akses"
            path="/admins"
            onDone={reload}
            hint="Orang ini mendapat akses pantauan ke semua gerai. Ia harus sudah punya akun GeraiExpress dan mendaftarkan TOTP saat pertama masuk ke konsol."
            field={{ name: "email", label: "Email akun", inputMode: "email", invalid: "Isi email yang valid.", parse: (raw) => (/^\S+@\S+\.\S+$/.test(raw) ? raw : undefined) }}
          />
        </span>
      }
    >
      <p className="mb-4 text-sm text-muted-foreground">Setiap perubahan butuh TOTP terbaru dan alasan, lalu dicatat di log audit. Akses Anda sendiri hanya bisa diubah oleh admin lain.</p>
      <DataTableShell
        caption="Daftar Super Admin"
        rows={data.items}
        rowKey={(a) => a.user_id}
        columns={[
          { key: "nama", header: "Nama", cell: (a) => <span className="flex flex-col"><span className="font-medium">{a.name}{a.user_id === data.me ? " (Anda)" : ""}</span><span className="text-xs text-muted-foreground">{a.email}</span></span> },
          { key: "totp", header: "TOTP", cell: (a) => <StatusChip tone={a.totp_state === "active" ? "safe" : "warn"}>{a.totp_state === "active" ? "TOTP aktif" : "TOTP belum aktif"}</StatusChip> },
          { key: "risiko", header: "Radar risiko", cell: (a) => <StatusChip tone={a.risk_review ? "primary" : "muted"}>{a.risk_review ? "Boleh lihat" : "Tidak"}</StatusChip> },
          { key: "status", header: "Status", cell: (a) => <StatusChip tone={a.status === "active" ? "safe" : "muted"}>{a.status === "active" ? "Aktif" : "Nonaktif"}</StatusChip> },
          { key: "aksi", header: "Aksi", cell: (a) => (a.user_id === data.me ? <span className="text-muted-foreground">—</span> : <AdminActions a={a} onDone={reload} />) },
        ]}
      />
    </Section>
  )
}
