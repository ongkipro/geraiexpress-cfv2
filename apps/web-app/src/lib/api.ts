// Same-origin JSON client for /api/app/* (spec 07 §4 envelope). Errors carry the server's Indonesian message.
export interface ApiErrorBody {
  code: string
  message: string
  field_errors: Record<string, string>
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message)
  }
}

/** Tells the server that this tab runs a client that reads unknown figures (`refuseOldTab`). */
const CLIENT = { "x-gx-client": "2" }
const NETWORK_MESSAGE = "Koneksi terputus. Periksa internet lalu coba lagi."

/** When a 401 said that the session is over; 0 once a later request succeeded. An answer already on its way back does not count. */
let endedAt = 0
/** The session is over: a refresh cannot help, only signing in (`RefreshFailed`). */
export const sessionEnded = () => endedAt > 0

export async function api<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown; idempotencyKey?: string; keepalive?: boolean } = {}): Promise<T> {
  const started = performance.now()
  let res: Response
  try {
    res = await fetch(`/api/app${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { ...CLIENT, ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...(init.idempotencyKey ? { "idempotency-key": init.idempotencyKey } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: "same-origin",
      keepalive: init.keepalive,
    })
  } catch {
    throw new ApiError(0, { code: "NETWORK", message: NETWORK_MESSAGE, field_errors: {} })
  }
  const json = (await res.json().catch(() => null)) as { ok: true; data: T } | { ok: false; error: ApiErrorBody } | null
  if (!json) throw new ApiError(res.status, { code: "BAD_RESPONSE", message: "Terjadi kesalahan pada sistem. Silakan coba lagi.", field_errors: {} })
  if (json.ok) {
    if (started > endedAt) endedAt = 0
  } else if (res.status === 401 && json.error.code === "UNAUTHENTICATED") endedAt = performance.now()
  if (!json.ok) throw new ApiError(res.status, json.error)
  return json.data
}
