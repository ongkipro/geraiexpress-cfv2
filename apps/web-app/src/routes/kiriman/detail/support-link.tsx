import { MessageCircleIcon } from "lucide-react"
import { AnchorButton } from "../../../components/admin/link-button"
import { supportLink, useSupport } from "../../../lib/support"
import { useWorkspace } from "../../../shell/workspace"

/** `Hubungi Bantuan` beside an order that Mengantar refused or holds; the INV is already in the text. */
export function SupportLink({ inv }: { inv: string }) {
  const w = useWorkspace()
  const support = useSupport()
  return (
    <AnchorButton variant="link" size="sm" className="self-start px-0" {...supportLink(support, w.tenant, inv)}>
      <MessageCircleIcon aria-hidden /> Hubungi Bantuan
    </AnchorButton>
  )
}
