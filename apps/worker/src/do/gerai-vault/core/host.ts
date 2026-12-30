// What code moved out of `GeraiVaultDO` may still reach on the object. Each member reads the object at the moment of the
// call (tests replace `env` and methods on the instance), so take it from the host where it is used and never keep a copy
// across an `await`. The class guards every RPC with `refusal` before it calls a body
// (the restore steps check the hold themselves); fences stay fields of the class.
// The object lives in a protected field of the class: nothing here is reachable over RPC. Add a member when a body needs it.
import type { Courier } from "@gx/mengantar-sdk"
import type { publicClient } from "../../../mengantar/factory"
import type { NotificationKind } from "../../../notifications"
import type { BackupSummary } from "../backup"
import type { ApiSpend } from "../api-spend"
import type { DispatchError, PickupRef } from "../dispatch"
import type { Platform } from "../masking"
import type { BalanceView, IssueResult, ObservedRate, ShipmentDetail, UnresolvedInv, VaultRefusal, VaultResult } from "../types"

/** The registered pickup contact of the default outlet, as Mengantar last got it. */
export type RegisteredContact = { address_id: string; area_id: string; name: string; pic: string; phone: string | null; street: string | null }

export interface VaultHost {
  readonly env: Env
  readonly storage: DurableObjectStorage
  /** One audit row; call it inside the transaction of the change it records. */
  audit(tenantId: string, at: number, actorType: "user" | "system", actorId: string | null, action: string, meta: Record<string, unknown>): void
  registeredContact(): RegisteredContact | null
  /** Sends a changed name or phone of the pickup contact to Mengantar; `before` = `registeredContact()` before the change. */
  syncPickupContact(tenantId: string, before: RegisteredContact | null): Promise<void>
  upsertDefaultOutlet(tenantId: string, o: { name: string; areaId: string; areaLabel?: string | null; street?: string | null; postalCode?: string | null; latitude?: number | null; longitude?: number | null }, now: number): Promise<VaultResult<string>>
  /** INVs and batches being issued, paid, cancelled or read back right now: the fence of the class. Take it before the first await. */
  readonly dispatching: Set<string>
  /** The D1 `recipient_risk_index` key of a stored `08…` phone. */
  phoneKey(phone: string): Promise<string>
  /** Await it after a commit that wrote to the outbox: the alarm exists before the answer leaves. */
  armOutbox(): Promise<void>
  /** Arms the alarm at the earliest named timer or outbox row; call it after a write that set a timer. */
  armAlarm(): Promise<void>
  /** Mengantar restricted the seller: its key starts nothing new until the reconnect. */
  restricted(): boolean
  /** The decrypted seller key, or null (none saved, or a rotation runs). Never log, return or store it. */
  sellerKey(tenantId: string): Promise<{ key: string; version: number } | null>
  returnsElsewhere(tenantId: string): Promise<VaultResult<boolean | null>>
  /** The live return setting as the desk last read it; the field lives on the class. */
  returnsRead: { at: number; id: string; value: Promise<boolean | null> } | null
  recordRecipientCodOutcome(tenantId: string, recipientId: string, outcome: "delivered" | "rts", now: number): Promise<VaultResult<{ delivered: number; rts: number; version: number } | null>>
  estimateRates(tenantId: string, q: { originId: string; destinationId: string; courier: Courier | "all"; weightKg: number }): Promise<{ ok: true; value: Record<string, ObservedRate> } | { ok: false; refused: VaultRefusal | "NO_KEY" | "KEY_REJECTED" | "PROVIDER_ERROR" }>
  /** Whether this is still the seller key in use: ask after an `await` on Mengantar. */
  keyVersionCurrent(version: number): boolean
  probeKey(tenantId: string): Promise<VaultResult<"ok" | "rejected" | "unknown" | "none">>
  addNotification(tenantId: string, n: { kind: NotificationKind; audience: "all" | "owner"; title: string; body?: string | null; link?: string | null; dedupeKey?: string }, now: number): Promise<VaultResult<string>>
  /** The ticket walk that runs now, and the tickets with a reply on its way: fences of the class (a restore waits for them). */
  ticketWalking: Promise<void> | null
  readonly ticketReplying: Set<string>
  /** Asks for a finance sync soon after a change (debounced). */
  scheduleFinanceSync(now: number): void
  /** The balance advice of Detail Kiriman; it may wait 3 s for Mengantar. */
  preflight(tenantId: string, slug: string): Promise<ShipmentDetail["preflight"]>
  /** Mengantar just said the balance does not cover this INV: reads it again. */
  shortBalance(tenantId: string, slug: string): Promise<BalanceView>
  /** Tenant status from D1; it throws when D1 does not answer. */
  suspended(tenantId: string): Promise<boolean>
  /** Turns a create or cancel nobody waits for any more into the unknown outcome. */
  adoptInterrupted(now: number): Promise<void>
  /** Set it with every claim of a create or cancel, so the alarm follows the row up; the field lives on the class. */
  maybeInFlight: boolean
  reconcileDispatch(tenantId: string, slug: string, now: number): Promise<IssueResult>
  allowRate(op: "issue" | "cancel" | "proof", perMinute: number, now: number): boolean
  /** The key and version for one Mengantar call, or a refusal. `forExisting`: it only reads or cancels an existing order. */
  keyForDispatch(tenantId: string, forExisting?: boolean): Promise<{ ok: true; key: string; version: number } | { ok: false; refused: "KEY_ROTATING" | "NO_KEY" | "KEY_REJECTED" }>
  pickupFor(tenantId: string, q: { courier_code: string; service_code: string; billable_weight_gram: number; origin_area_id: string; destination_area_id: string; provider_weight_kg_text: string }, apiKey: string, now: number): Promise<{ ok: true; value: PickupRef & { outletId: string } } | { ok: false; error: DispatchError }>
  /** Waits for the other creates of this courier and returns the release (the turns are a field of the class). */
  createTurn(courier: string): Promise<() => void>
  /** One running Mengantar call per `key`; whoever asks meanwhile gets the same answer. */
  shared(key: string, run: () => Promise<void>): Promise<void>
  waitUntil(work: Promise<unknown>): void
  /** Takes the turn of this batch (null: it is yours, give it back in `dispatching`), or answers who has it now. */
  takeTurn(by: "pay" | "cancel" | "read", batch: string): DispatchError | null
  payUnpaid(tenantId: string, slug: string, actorId: string, now: number): Promise<IssueResult>
  /** Does the Mengantar balance cover each debit? It may read the balance. */
  coverage(tenantId: string, debits: Array<number | null>): Promise<BalanceView & { sufficient: Array<boolean | null> }>
  dispatchShipment(tenantId: string, slug: string, actorId: string, now: number, platform: Platform, apiSpend?: ApiSpend | null, perMinute?: number): Promise<IssueResult>
  cancelShipment(tenantId: string, slug: string, actorId: string, reason: string): Promise<{ ok: true; value: { state: string } } | { ok: false; refused?: VaultRefusal; error?: DispatchError }>
  /** The newest known balance and when it was read (null = it proves nothing any more). */
  knownBalance(): { idr: number | null; at: number | null }
  pendingKeyRotation(tenantId: string, now: number): Promise<VaultResult<{ sellerId: string; keyVersion: number; state: "in_flight" | "unknown" } | null>>
  completeKeyRotation(tenantId: string, keyVersion: number, next: { apiKey: string; callbackSecret?: string | null; readBack?: boolean }, now: number): Promise<{ ok: true; value: { routes: { token: string; keyVersion: number; previous: string | null }; webhookSecretReset: boolean } } | { ok: false; refused: VaultRefusal | "STALE_KEY_VERSION" }>
  /** The restore that holds this object, as the object knows it now. */
  holdId(): string | null
  /** The same, after asking D1 once per start of the object; it throws when D1 does not answer. */
  onHold(tenantId: string): Promise<boolean>
  /** Tests make a small gerai take many pieces. */
  readonly exportChunk: number | undefined
  writeExport(tenantId: string, key: string, now: number, abandon?: () => boolean): Promise<BackupSummary | null>
  verifyExport(tenantId: string, key: string, checksum?: string): Promise<boolean>
  /** The tenant this object is bound to, or null. */
  tenantId(): string | null
  /** The guard of every feature RPC: null = this tenant may work here now. */
  refusal(tenantId: string): VaultRefusal | null
  putHold(restoreId: string): void
  /** D1 was asked for a hold in this start of the object, or a later word is known; the field lives on the class. */
  holdChecked: boolean
  /** Point-in-time recovery of the object; read it at each use (tests replace it). */
  readonly pitr: { current(): Promise<string>; at(time: number): Promise<string>; onNextStart(bookmark: string): Promise<string>; restart(): void }
  /** Tells a restarted object from the one that wrote the restore marker. */
  readonly bootId: string
  /** A repair runs now (the fence of the class). */
  repairing: boolean
  /** Names of the work with Mengantar or D1 that still runs. */
  unfinishedWork(now: number): string[]
  readBackAfterRestore(client: ReturnType<typeof publicClient> | null, slug: string, now: number): Promise<UnresolvedInv["why"] | null>
}
