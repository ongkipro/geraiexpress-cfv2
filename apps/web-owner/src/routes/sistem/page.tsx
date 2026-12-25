import { useNavigate, useSearch } from "@tanstack/react-router"
import { PageHeader } from "@shared/components/admin/page"
import { Tabs, TabsList, TabsTrigger } from "@shared/components/ui/tabs"
import { Admins } from "./admin"
import { AuditLog } from "./audit"
import { Health } from "./kesehatan"
import { MengantarConfig } from "./mengantar"
import { Profile } from "./profil"

// Super Admin `Sistem & Audit` (visual 07 §3.3): integration & relay health, Mengantar Partner API config, audit log, admin access, company profile.
type Tab = "kesehatan" | "mengantar" | "audit" | "admin" | "profil"

export function SistemPage() {
  const { tab } = useSearch({ strict: false }) as { tab?: Tab }
  const navigate = useNavigate()
  const current: Tab = tab ?? "kesehatan"
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader title="Sistem & Audit" description="Kesehatan integrasi, konfigurasi Mengantar API, log audit, daftar admin, dan profil perusahaan." />
      <Tabs value={current} onValueChange={(v) => navigate({ to: "/sistem", search: v === "kesehatan" ? {} : { tab: v as Exclude<Tab, "kesehatan"> } })} className="min-w-0">
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
          <TabsList aria-label="Bagian sistem" className="w-max max-w-none min-w-full flex-nowrap md:min-w-0">
            <TabsTrigger value="kesehatan">Kesehatan & Relay</TabsTrigger>
            <TabsTrigger value="mengantar">Integrasi Mengantar</TabsTrigger>
            <TabsTrigger value="audit">Log Audit</TabsTrigger>
            <TabsTrigger value="admin">Akses Admin</TabsTrigger>
            <TabsTrigger value="profil">Profil Perusahaan</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>
      {current === "kesehatan" ? <Health /> : current === "mengantar" ? <MengantarConfig /> : current === "audit" ? <AuditLog /> : current === "admin" ? <Admins /> : <Profile />}
    </div>
  )
}
