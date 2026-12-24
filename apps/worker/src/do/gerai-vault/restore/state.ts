// The D1 row of a gerai restore (`tenant_restores`): it outlives the rollback of the object, so it decides who is on
// hold. Shared by the ops route, the tenant object and the queue consumers.
export type RestoreState = "holding" | "held" | "restoring" | "restored" | "repaired" | "undoing" | "undone" | "releasing" | "released"

export type RestoreRow = {
  id: string
  tenant_id: string
  state: RestoreState
  prior_status: "active" | "suspended"
  reason: string
  requested_by: string
  target_at: number | null
  hold_at: number | null
  snapshot_key: string | null
  snapshot_checksum: string | null
  undo_bookmark: string | null
  marker: string | null
  last_error: string | null
  created_at: number
  updated_at: number
  released_at: number | null
}

/** Pre-restore snapshots live beside the daily exports, never among them: the daily retention must not see them. */
export const restoreSnapshotKey = (tenantId: string, restoreId: string) => `t/${tenantId}/restore/${restoreId}.json.gz`

export const readRestore = (db: D1Database, id: string) => db.prepare("SELECT * FROM tenant_restores WHERE id = ?").bind(id).first<RestoreRow>()

/** The gerai's restore that is not released yet: its status may not be changed and its queued work waits. */
export const openRestore = (db: D1Database, tenantId: string) => db.prepare("SELECT * FROM tenant_restores WHERE tenant_id = ? AND state != 'released'").bind(tenantId).first<RestoreRow>()

/**
 * The hold an object must put back when it starts without one (the restart that rolls it back also removes its own flag).
 * `holding` is left out: nothing was rolled back yet and a running key rotation may still have to finish. `releasing`
 * is left out: the object has already lifted its hold.
 */
export const holdToKeep = (db: D1Database, tenantId: string) =>
  db.prepare("SELECT id FROM tenant_restores WHERE tenant_id = ? AND state IN ('held','restoring','restored','repaired','undoing','undone')").bind(tenantId).first<string>("id")

type Settable = Partial<Pick<RestoreRow, "target_at" | "hold_at" | "snapshot_key" | "snapshot_checksum" | "undo_bookmark" | "marker" | "last_error" | "released_at">>

/** One step of the state machine; false = another call moved the row first (nothing was written). */
export async function moveRestore(db: D1Database, id: string, from: RestoreState[], to: RestoreState, set: Settable = {}): Promise<boolean> {
  const cols = Object.keys(set) as Array<keyof Settable>
  const r = await db
    .prepare(`UPDATE tenant_restores SET state = ?, updated_at = ?${cols.map((c) => `, ${c} = ?`).join("")} WHERE id = ? AND state IN (${from.map(() => "?").join(",")})`)
    .bind(to, Date.now(), ...cols.map((c) => set[c] ?? null), id, ...from)
    .run()
  return r.meta.changes === 1
}
