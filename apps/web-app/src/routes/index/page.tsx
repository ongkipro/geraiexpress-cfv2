import { isOwner, useWorkspace } from "../../shell/workspace"
import { CounterHome } from "./counter-home"
import { OwnerDashboard } from "./owner-home"

export function DashboardPage() {
  const w = useWorkspace()
  return isOwner(w) ? <OwnerDashboard /> : <CounterHome name={w.user.name} tenant={w.tenant.name} />
}
