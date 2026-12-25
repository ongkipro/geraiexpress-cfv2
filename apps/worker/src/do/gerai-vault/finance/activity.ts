// `Aktivitas Anggota` (TASK-1225): what each member recorded in one WIB period — INVs created, counter payments by
// method, COD payouts to senders, payment voids and cancellations. Owner only. These are records in this app, not proof of cash in a drawer;
// payments are gross and voids stand beside them, never netted. An untouched draft is not an INV yet;
// one with a recorded payment is, also before its resi is issued or after that payment was voided.
import type { AppRole } from "../../../dto/projection"
import { pageOf, type Paged, type Range } from "./lists"
import type { ReceiptMethod } from "../payment"

type Sum = { count: number; idr: number }
interface Counts { inv: number; cancelled: number; paid: Record<ReceiptMethod, Sum>; voids: Sum; payouts: Sum; payoutVoids: Sum }
interface VoidSql { id: string; kind: "void_payment" | "cancel" | "void_sender_payout"; slug: string; at: number; actor: string; amount_idr: number | null; method: string | null; reason: string | null }
/** `actor` is a user id, or `api` / `system` for what no person did or nobody recorded. */
export interface ActivityFacts { actors: Array<Counts & { actor: string }>; voids: Paged<VoidSql> }

const actorSql = (col: string) => `CASE WHEN ${col} LIKE 'apikey:%' OR ${col} LIKE 'mcp:%' THEN 'api' ELSE COALESCE(${col}, 'system') END`
const none = (): Counts => ({ inv: 0, cancelled: 0, paid: { tunai: { count: 0, idr: 0 }, qris: { count: 0, idr: 0 }, transfer: { count: 0, idr: 0 }, deposit: { count: 0, idr: 0 } }, voids: { count: 0, idr: 0 }, payouts: { count: 0, idr: 0 }, payoutVoids: { count: 0, idr: 0 } })

// Every cancellation made here writes a `shipment.cancel` audit row with its actor in the same transaction.
const VOIDS = `SELECT id, event AS kind, shipment_slug AS slug, created_at AS at, ${actorSql("actor_user_id")} AS actor, amount_idr, method, reason
    FROM counter_receipts WHERE event IN ('void_payment','void_sender_payout') AND created_at >= ?1 AND created_at < ?2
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
  for (const x of sql.exec<{ actor: string; c: number; s: number }>(
    `SELECT ${actorSql("actor_user_id")} AS actor, COUNT(*) AS c, SUM(amount_idr) AS s FROM counter_receipts WHERE event = 'sender_cod_payout' AND created_at >= ? AND created_at < ? GROUP BY 1`,
    r.fromMs,
    r.toMs,
  )) of(x.actor).payouts = { count: x.c, idr: x.s }
  let total = 0
  for (const x of sql.exec<{ actor: string; kind: VoidSql["kind"]; c: number; s: number | null }>(`SELECT actor, kind, COUNT(*) AS c, SUM(amount_idr) AS s FROM (${VOIDS}) GROUP BY 1, 2`, r.fromMs, r.toMs)) {
    total += x.c
    const who = of(x.actor)
    if (x.kind === "cancel") who.cancelled = x.c
    else who[x.kind === "void_payment" ? "voids" : "payoutVoids"] = { count: x.c, idr: x.s ?? 0 }
  }
  const { offset, ...p } = pageOf(total, page)
  const items = sql.exec<VoidSql & Record<string, SqlStorageValue>>(`${VOIDS} ORDER BY at DESC, id DESC LIMIT ?3 OFFSET ?4`, r.fromMs, r.toMs, p.pageSize, offset).toArray()
  return { actors: [...by].map(([actor, c]) => ({ actor, ...c })), voids: { ...p, items } }
}

// `Meja Retur` audits a reveal at every intake; on an INV without masking nothing hidden was opened, so it is left out.
const ACCESS = `FROM audit_logs WHERE action IN ('label.reprint','label.proof_reprint','true_sender_reveal') AND at >= ?1 AND at < ?2
    AND NOT (action = 'true_sender_reveal' AND COALESCE(json_extract(metadata_json, '$.reason'), '') = 'Meja Retur' AND COALESCE(json_extract(metadata_json, '$.preset'), 'standar_gerai') = 'standar_gerai')`
export type AccessSql = { id: string; at: number; actor: string; slug: string; action: "label.reprint" | "label.proof_reprint" | "true_sender_reveal"; reason: string | null }
/** `Cetak Ulang & Buka Data Pengirim`: who, when and the recorded reason. The revealed identity is not in the audit row. */
export function accessFacts(sql: SqlStorage, r: Range, page: number): Paged<AccessSql> {
  const { offset, ...p } = pageOf(sql.exec<{ n: number }>(`SELECT COUNT(*) AS n ${ACCESS}`, r.fromMs, r.toMs).one().n, page)
  const items = sql
    .exec<AccessSql>(`SELECT id, at, ${actorSql("actor_id")} AS actor, json_extract(metadata_json, '$.slug') AS slug, action, json_extract(metadata_json, '$.reason') AS reason ${ACCESS} ORDER BY at DESC, id DESC LIMIT ?3 OFFSET ?4`, r.fromMs, r.toMs, p.pageSize, offset)
    .toArray()
  return { ...p, items }
}

export interface ActivityMember { id: string; name: string; role: AppRole }
const OTHERS = [["former", "Anggota lama"], ["api", "API"], ["system", "Tidak tercatat"]] as const

/** Names for the active members of this gerai only; everyone else is one `Anggota lama`. */
function naming(members: ActivityMember[]) {
  const active = new Map(members.map((m) => [m.id, m]))
  const keyOf = (actor: string) => (actor === "api" || actor === "system" || active.has(actor) ? actor : "former")
  const nameOf = (key: string) => active.get(key)?.name ?? OTHERS.find(([k]) => k === key)![1]
  /** The page with the actor of each row replaced by a name. */
  const named = <T extends { actor: string }>(p: Paged<T>) => ({ ...p, items: p.items.map(({ actor, ...x }) => ({ ...x, name: nameOf(keyOf(actor)) })) })
  return { active, keyOf, nameOf, named }
}
export const namedAccess = (p: Paged<AccessSql>, members: ActivityMember[]) => naming(members).named(p)

/** One row per person, by name: not a ranking. */
export function namedActivity(f: ActivityFacts, members: ActivityMember[]) {
  const { active, keyOf, nameOf, named } = naming(members)
  const sums = new Map<string, Counts>()
  const add = (a: Sum, b: Sum) => ({ count: a.count + b.count, idr: a.idr + b.idr })
  for (const { actor, ...c } of f.actors) {
    const t = sums.get(keyOf(actor)) ?? none()
    for (const m of Object.keys(t.paid) as ReceiptMethod[]) t.paid[m] = add(t.paid[m], c.paid[m])
    sums.set(keyOf(actor), { inv: t.inv + c.inv, cancelled: t.cancelled + c.cancelled, paid: t.paid, voids: add(t.voids, c.voids), payouts: add(t.payouts, c.payouts), payoutVoids: add(t.payoutVoids, c.payoutVoids) })
  }
  const order = [...members].sort((a, b) => a.name.localeCompare(b.name, "id") || a.id.localeCompare(b.id)).map((m) => m.id)
  const people = [...order, ...OTHERS.map(([k]) => k)].filter((k) => sums.has(k)).map((key) => ({ key, name: nameOf(key), role: active.get(key)?.role ?? null, ...sums.get(key)! }))
  return { people, voids: named(f.voids) }
}
