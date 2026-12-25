// Opaque random tokens (sessions, reset links, invitations, sign-up tickets) and their peppered hashes.
import { sha256Hex } from "../crypto"

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")

export function newToken(bytes = 32): string {
  return b64u(crypto.getRandomValues(new Uint8Array(bytes)))
}

export function tokenHash(pepper: string, purpose: string, token: string): Promise<string> {
  return sha256Hex(`${pepper}:${purpose}:${token}`)
}

/** Numeric one-time code (6 digits unless told otherwise) from a CSPRNG without modulo bias. */
export function newOtp(digits: 6 | 8 = 6): string {
  const n = 10 ** digits
  const limit = Math.floor(2 ** 32 / n) * n
  const buf = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(buf)
    const v = buf[0]!
    if (v < limit) return String(v % n).padStart(digits, "0")
  }
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/
