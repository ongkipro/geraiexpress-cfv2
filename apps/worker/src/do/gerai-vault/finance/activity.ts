// `Aktivitas Anggota` (TASK-1225): what each member recorded in one WIB period — INVs created, counter payments by
// method, payment voids and cancellations. Owner only. These are records in this app, not proof of cash in a drawer;
// payments are gross and voids stand beside them, never netted. An untouched draft is not an INV yet;
// one with a recorded payment is, also before its resi is issued or after that payment was voided.
import type { AppRole } from "../../../dto/projection"
import { pageOf, type Paged, type Range } from "./lists"
import type { ReceiptMethod } from "../payment"

type Sum = { count: number; idr: number }
interface Counts { inv: number; cancelled: number; paid: Record<ReceiptMethod, Sum>; voids: Sum }
interface VoidSql { id: string; kind: "void_payment" | "cancel"; slug: string; at: number; actor: string; amount_idr: number | null; method: string | null; reason: string | null }
/** `actor` is a user id, or `api` / `system` for what no person did or nobody recorded. */
export interface ActivityFacts { actors: Array<Counts & { actor: string }>; voids: Paged<VoidSql> }

const actorSql = (col: string) => `CASE WHEN ${col} LIKE 'apikey:%' OR ${col} LIKE 'mcp:%' THEN 'api' ELSE COALESCE(${col}, 'system') END`
const none = (): Counts => ({ inv: 0, cancelled: 0, paid: { tunai: { count: 0, idr: 0 }, qris: { count: 0, idr: 0 }, transfer: { count: 0, idr: 0 }, deposit: { count: 0, idr: 0 } }, voids: { count: 0, idr: 0 } })

// Every cancellation made here writes a `shipment.cancel` audit row with its actor in the same transaction.
const VOIDS = `SELECT id, 'void_payment' AS kind, shipment_slug AS slug, created_at AS at, ${actorSql("actor_user_id")} AS actor, amount_idr, method, reason
    FROM counter_receipts WHERE event = 'void_payment' AND created_at >= ?1 AND created_at < ?2
  UNION ALL
  SELECT id, 'cancel', json_extract(metadata_json, '$.slug'), at, ${actorSql("actor_id")}, NULL, NULL, json_extract(metadata_json, '$.reason')
    FROM audit_logs WHERE action = 'shipment.cancel' AND at >= ?1 AND at < ?2`

export function activityFacts(sql: SqlStorage, r: Range, page: number): ActivityFacts {
  const by = new Map<string, Counts>()
  const of = (actor: string) => by.get(actor) ?? by.set(actor, none()).get(actor)!
  for (const x of sql.exec<{ actor: string; c: number }>(
    `SELECT CASE WHEN entry_channel = 'api_mcp' THEN 'api' ELSE ${actorSql("created_by_user_id")} END AS actor, COUNT(*) AS c FROM shipments WHERE (dispatch_state != 'draft' OR EXISTS (SELECT 1 FROM counter_receipts r WHERE r.shipment_slug = shipments.slug AND r.event = 'mark_paid')) AND created_at >= ? AND created_at < ? GROUP BY 1`,
    r.fromMs,
    r.toMs,
  )) of(x.actor).inv = x.c
  for (const x of sql.exec<{ actor: string; method: ReceiptMethod; c: number; s: number }>(
    `SELECT ${actorSql("actor_user_id")} AS actor, method, COUNT(*) AS c, SUM(amount_idr) AS s FROM counter_receipts WHERE event = 'mark_paid' AND created_at >= ? AND created_at < ? GROUP BY 1, 2`,
    r.fromMs,
    r.toMs,
  )) of(x.actor).paid[x.method] = { count: x.c, idr: x.s }
  let total = 0
  for (const x of sql.exec<{ actor: string; kind: VoidSql["kind"]; c: number; s: number | null }>(`SELECT actor, kind, COUNT(*) AS c, SUM(amount_idr) AS s FROM (${VOIDS}) GROUP BY 1, 2`, r.fromMs, r.toMs)) {
    total += x.c
    if (x.kind === "cancel") of(x.actor).cancelled = x.c
    else of(x.actor).voids = { count: x.c, idr: x.s ?? 0 }
  }
  const { offset, ...p } = pageOf(total, page)
  const items = sql.exec<VoidSql & Record<string, SqlStorageValue>>(`${VOIDS} ORDER BY at DESC, id DESC LIMIT ?3 OFFSET ?4`, r.fromMs, r.toMs, p.pageSize, offset).toArray()
  return { actors: [...by].map(([actor, c]) => ({ actor, ...c })), voids: { ...p, items } }
}

export interface ActivityMember { id: string; name: string; role: AppRole }
const OTHERS = [["former", "Anggota lama"], ["api", "API"], ["system", "Tidak tercatat"]] as const

/** Names for the active members of this gerai only; everyone else is one `Anggota lama` row. By name, not a ranking. */
export function namedActivity(f: ActivityFacts, members: ActivityMember[]) {
  const active = new Map(members.map((m) => [m.id, m]))
  const keyOf = (actor: string) => (actor === "api" || actor === "system" || active.has(actor) ? actor : "former")
  const nameOf = (key: string) => active.get(key)?.name ?? OTHERS.find(([k]) => k === key)![1]
  const sums = new Map<string, Counts>()
  const add = (a: Sum, b: Sum) => ({ count: a.count + b.count, idr: a.idr + b.idr })
  for (const { actor, ...c } of f.actors) {
    const t = sums.get(keyOf(actor)) ?? none()
    for (const m of Object.keys(t.paid) as ReceiptMethod[]) t.paid[m] = add(t.paid[m], c.paid[m])
    sums.set(keyOf(actor), { inv: t.inv + c.inv, cancelled: t.cancelled + c.cancelled, paid: t.paid, voids: add(t.voids, c.voids) })
  }
  const order = [...members].sort((a, b) => a.name.localeCompare(b.name, "id") || a.id.localeCompare(b.id)).map((m) => m.id)
  const people = [...order, ...OTHERS.map(([k]) => k)].filter((k) => sums.has(k)).map((key) => ({ key, name: nameOf(key), role: active.get(key)?.role ?? null, ...sums.get(key)! }))
  return { people, voids: { ...f.voids, items: f.voids.items.map(({ actor, ...v }) => ({ ...v, name: nameOf(keyOf(actor)) })) } }
}
