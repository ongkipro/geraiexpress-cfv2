import { EmptyState, PageHeader, SectionCard } from "../components/admin/page"
import { LockKeyholeIcon } from "lucide-react"
import { LinkButton } from "../components/admin/link-button"

// Page states (visual 07 §3 legend) now come from the shared admin kit (DEC-236); these names stay for existing pages.
export { EmptyState, ErrorState, LoadingState } from "../components/admin/page"
export const PageTitle = PageHeader

export function Forbidden() {
  return (
    <div>
      <PageHeader title="Akses ditolak" />
      <SectionCard title="Menu khusus pemilik">
        <EmptyState icon={LockKeyholeIcon} title="Menu ini hanya untuk pemilik gerai" body="Minta pemilik gerai membuka menu ini atau mengubah peran akun Anda." action={<LinkButton variant="outline" to="/">Kembali ke Beranda</LinkButton>} />
      </SectionCard>
    </div>
  )
}
