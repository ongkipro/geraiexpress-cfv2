// Read, open and answer Mengantar tickets.
import { AppError, ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import type { TicketDetailValue, TicketsOp, TicketsValue } from "../../do/gerai-vault"
import { checkAttachment, labelAuthors, parseCreate, parseReply, TICKET_COPY, TICKET_KINDS, TICKET_TABS, VIDEO_MAX_BYTES, type ListQuery as TicketListQuery, type TicketKindFilter, type TicketTab } from "../../do/gerai-vault/tickets"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, body, slugParam, vaultErr, actorOf } from "./context"

export function mountTickets(r: Route): void {
  // Tiket (TASK-745, DEC-275, spec 04 §4): Mengantar tickets & claims, called with the gerai's own key inside its
  // object. Courier and resi of a new ticket come from the INV, never the body; claims and `claimAmountIdr` are owner-only.
  const tickets = async (c: AppCtx, op: TicketsOp, shape: (v: TicketsValue) => unknown = (v) => v) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).ticketsOp(m.tenantId, actorOf(c), op)
    if (!r.ok) {
      const e = r.error
      if (e?.retryAt) {
        const secs = String(Math.max(1, Math.ceil((e.retryAt - now()) / 1000)))
        return Response.json({ ok: false, error: { code: e.code, message: e.message, field_errors: {}, retryAt: e.retryAt } }, { status: e.status, headers: { "cache-control": "no-store", "retry-after": secs } })
      }
      return vaultErr(r)
    }
    return ok(projectFor(m.role, await shape(r.value)))
  }
  const ticketQuery = (c: AppCtx): TicketListQuery => {
    const tab = c.req.query("tab") ?? ""
    const type = c.req.query("type")
    return { tab: (TICKET_TABS as readonly string[]).includes(tab) ? (tab as TicketTab) : null, type: (TICKET_KINDS as readonly string[]).includes(type ?? "") ? (type as TicketKindFilter) : null, q: c.req.query("q") ?? null, page: Number(c.req.query("page") ?? "1") }
  }
  const ticketIdParam = (c: AppCtx) => (c.req.param("ticketId") ?? "").slice(0, 64)
  r("GET", "/tickets", "app_member", "role", (c) => tickets(c, { op: "list", query: ticketQuery(c) }))
  r("POST", "/tickets/sync", "app_member", "role", (c) => tickets(c, { op: "sync", query: ticketQuery(c) }))
  r("POST", "/tickets/attachments", "app_member", "role", async (c) => {
    // One photo or video, checked here (name, content, size) before it is forwarded to Mengantar; never stored in R2.
    const tooLarge = () => new AppError(413, "FILE_TOO_LARGE", "File terlalu besar. Foto maksimal 2 MB, video maksimal 10 MB.", { file: "File terlalu besar." })
    if (Number(c.req.header("content-length") ?? "0") > VIDEO_MAX_BYTES + 64 * 1024) throw tooLarge()
    let form: FormData
    try {
      form = await c.req.raw.formData()
    } catch {
      throw new AppError(422, "INVALID_ATTACHMENT", "Kirim satu file foto atau video.", { file: "Pilih satu file." })
    }
    const files = form.getAll("file")
    if (files.length !== 1 || typeof files[0] === "string") throw new AppError(422, "INVALID_ATTACHMENT", "Kirim satu file foto atau video per unggahan.", { file: "Pilih satu file." })
    const file = files[0] as File
    const bytes = await file.arrayBuffer()
    const checked = checkAttachment(file.name, bytes.byteLength, new Uint8Array(bytes.slice(0, 16)))
    if ("code" in checked) throw new AppError(checked.status, checked.code, checked.message, checked.fields ?? {})
    const name = file.name.replace(/[^\w.\- ]+/g, "_").slice(-120)
    return tickets(c, { op: "upload", bytes, fileName: name, contentType: checked.contentType })
  })
  r("GET", "/tickets/:ticketId", "app_member", "role", (c) =>
    tickets(c, { op: "detail", ticketId: ticketIdParam(c) }, async (v) => {
      const d = v as TicketDetailValue
      const me = c.get("session").user.id
      // Names of this gerai's active members only, read when a colleague (or a former member) wrote a message; ids stay here.
      const others = d.messages.some((m) => m.authorId !== null && m.authorId !== me)
      const members = others
        ? await c.env.DB.prepare("SELECT u.id, u.name FROM tenant_members m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.status = 'active'").bind(c.get("membership")!.tenantId).all<{ id: string; name: string }>()
        : { results: [] }
      return { ...d, messages: labelAuthors(d.messages, me, new Map(members.results.map((u) => [u.id, u.name]))) }
    }),
  )
  r("POST", "/tickets", "app_member", "role", async (c) => {
    const parsed = parseCreate(await body(c))
    if ("code" in parsed) throw new AppError(parsed.status, parsed.code, parsed.message, parsed.fields ?? {})
    if (parsed.type !== "order" && c.get("membership")!.role !== "gerai_admin") throw new AppError(403, "CLAIM_OWNER_ONLY", TICKET_COPY.claimOwnerOnly)
    return tickets(c, { op: "create", input: parsed })
  })
  r("POST", "/tickets/:ticketId/reply", "app_member", "role", async (c) => {
    const parsed = parseReply(await body(c))
    if ("code" in parsed) throw new AppError(parsed.status, parsed.code, parsed.message, parsed.fields ?? {})
    return tickets(c, { op: "reply", ticketId: ticketIdParam(c), message: parsed.message, attachments: parsed.attachments })
  })
  r("POST", "/tickets/:ticketId/handled", "app_member", "role", async (c) => {
    const b = await body(c)
    if (typeof b.handled !== "boolean") throw new AppError(422, "INVALID_REQUEST", "Pilih apakah tiket ini masih perlu dibalas.")
    return tickets(c, { op: "handled", ticketId: ticketIdParam(c), handled: b.handled, answerAt: typeof b.answerAt === "number" ? b.answerAt : null })
  })
  r("GET", "/shipments/:slug/tickets", "app_member", "role", (c) => tickets(c, { op: "shipment", slug: slugParam(c) }))
}
