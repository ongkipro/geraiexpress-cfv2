import { UsersIcon } from "lucide-react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { ErrorState, LoadingState, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { ReloadButton, ReloadFailed } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { useApi } from "../../lib/use-api"

interface AdminRow { user_id: string; name: string; email: string; totp_state: string; status: string; risk_review: number }
interface AdminData { items: AdminRow[]; me: string }

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || "A"

function AdminActions({ a, onDone }: { a: AdminRow; onDone: () => void }) {
  const target = `${a.name} (${a.email})`
  const id = encodeURIComponent(a.user_id)
  if (a.status !== "active") {
    return (
      <ReasonAction
        label="Aktifkan kembali"
        confirmLabel="Aktifkan"
        variant="outline"
        path="/admins"
        extra={{ email: a.email }}
        onDone={onDone}
        target={target}
        hint="Akses konsol dibuka lagi dengan TOTP dan izin radar risiko yang terakhir berlaku."
      />
    )
  }
  return (
    <span className="flex flex-wrap gap-2">
      <ReasonAction
        label="Reset TOTP"
        confirmLabel="Reset TOTP"
        variant="outline"
        path={`/admins/${id}/totp-reset`}
        onDone={onDone}
        target={target}
        hint="Gunakan bila admin ini kehilangan HP dan kode pemulihannya. Sesi konsolnya berakhir, kode pemulihannya dihapus, dan ia mendaftarkan TOTP baru saat masuk lagi."
      />
      <ReasonAction
        label={a.risk_review ? "Cabut radar risiko" : "Izinkan radar risiko"}
        confirmLabel={a.risk_review ? "Cabut izin" : "Beri izin"}
        variant="outline"
        path={`/sistem/admin/${id}/risk-review`}
        extra={{ enabled: !a.risk_review }}
        onDone={onDone}
        target={target}
        hint="Radar Risiko COD menampilkan riwayat penerima COD lintas gerai."
      />
      <ReasonAction
        label="Cabut akses"
        confirmLabel="Ya, cabut akses"
        variant="destructive"
        path={`/admins/${id}/disable`}
        onDone={onDone}
        target={target}
        hint="Admin ini langsung keluar dari konsol dan tidak bisa masuk lagi sampai diaktifkan kembali. Akun gerainya, bila ada, tidak berubah."
      />
    </span>
  )
}

export function Admins() {
  const { data, error, loading, refreshing, reload } = useApi<AdminData>("/sistem/admin")
  if (loading) return <LoadingState label="Memuat daftar Super Admin" />
  if (!data) return <ErrorState message={error ?? "Gagal memuat."} onRetry={reload} />
  return (
    <>
      <ReloadFailed error={error} onRetry={reload} />
      <AdminList data={data} refreshing={refreshing} reload={reload} />
    </>
  )
}

function AdminList({ data, refreshing, reload }: { data: AdminData; refreshing: boolean; reload: () => void }) {
  return (
    <SectionCard
      id="daftar-admin"
      icon={UsersIcon}
      title="Daftar Super Admin"
      description="Setiap perubahan butuh TOTP terbaru dan alasan, lalu dicatat di log audit. Akses Anda sendiri hanya bisa diubah oleh admin lain."
      action={
        <span className="flex flex-wrap gap-2">
          <ReloadButton size="sm" loading={refreshing} onClick={reload} />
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
      flush
    >
      <DataTableShell
        bare
        caption="Daftar Super Admin"
        rows={data.items}
        rowKey={(a) => a.user_id}
        columns={[
          {
            key: "nama",
            header: "Nama",
            wrap: true,
            cell: (a) => (
              <span className="flex items-center gap-2.5">
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-tint text-xs font-semibold text-primary">
                  {initial(a.name)}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{a.name}{a.user_id === data.me ? " (Anda)" : ""}</span>
                  <span className="truncate text-xs text-muted-foreground">{a.email}</span>
                  <span className="mt-1 flex flex-wrap gap-1 @[56rem]:hidden">
                    <StatusBadge tone={a.totp_state === "active" ? "safe" : "warn"}>{a.totp_state === "active" ? "TOTP aktif" : "TOTP belum aktif"}</StatusBadge>
                    <StatusBadge tone={a.risk_review ? "primary" : "muted"}>{a.risk_review ? "Boleh lihat" : "Tidak"}</StatusBadge>
                  </span>
                </span>
              </span>
            ),
          },
          { key: "totp", header: "TOTP", wide: true, cell: (a) => <StatusBadge tone={a.totp_state === "active" ? "safe" : "warn"}>{a.totp_state === "active" ? "TOTP aktif" : "TOTP belum aktif"}</StatusBadge> },
          { key: "risiko", header: "Radar risiko", wide: true, cell: (a) => <StatusBadge tone={a.risk_review ? "primary" : "muted"}>{a.risk_review ? "Boleh lihat" : "Tidak"}</StatusBadge> },
          { key: "status", header: "Status", cell: (a) => <StatusBadge tone={a.status === "active" ? "safe" : "muted"}>{a.status === "active" ? "Aktif" : "Nonaktif"}</StatusBadge> },
          { key: "aksi", header: "Aksi", className: "whitespace-normal", cell: (a) => (a.user_id === data.me ? <span className="text-muted-foreground">—</span> : <AdminActions a={a} onDone={reload} />) },
        ]}
        mobile={(a) => (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-tint text-sm font-semibold text-primary">
                {initial(a.name)}
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium text-slate-950">{a.name}{a.user_id === data.me ? " (Anda)" : ""}</span>
                <span className="truncate text-xs text-muted-foreground">{a.email}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge tone={a.totp_state === "active" ? "safe" : "warn"}>{a.totp_state === "active" ? "TOTP aktif" : "TOTP belum aktif"}</StatusBadge>
              <StatusBadge tone={a.risk_review ? "primary" : "muted"}>{a.risk_review ? "Boleh lihat" : "Tidak"}</StatusBadge>
              <StatusBadge tone={a.status === "active" ? "safe" : "muted"}>{a.status === "active" ? "Aktif" : "Nonaktif"}</StatusBadge>
            </div>
            {a.user_id === data.me ? null : (
              <div className="border-t border-slate-100 pt-2.5">
                <AdminActions a={a} onDone={reload} />
              </div>
            )}
          </div>
        )}
      />
    </SectionCard>
  )
}
