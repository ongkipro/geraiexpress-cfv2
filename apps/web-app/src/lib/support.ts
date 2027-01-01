import { useEffect, useState } from "react"
import { api } from "./api"

/** The platform's support contact (`GET /support`, set by the Super Admin in `Sistem › Profil Legal`). */
export interface Support { whatsapp: string | null; email: string }
const FALLBACK: Support = { whatsapp: null, email: "bantuan@geraiexpress.com" }

/** `null` until the contact is read; a failed read answers the fallback email. */
export function useSupport(): Support | null {
  const [support, setSupport] = useState<Support | null>(null)
  useEffect(() => {
    api<Support>("/support").then(setSupport).catch(() => setSupport(FALLBACK))
  }, [])
  return support
}

/**
 * Link attributes of `Hubungi Bantuan`: WhatsApp with a text that says which gerai (and INV) it is about, else email.
 * The text never names a customer, phone number, address or amount.
 */
export function supportLink(support: Support | null, tenant: { name: string; slug: string }, inv?: string): { href: string; target?: string; rel?: string } {
  if (!support?.whatsapp) return { href: `mailto:${support?.email ?? FALLBACK.email}` }
  const text = `Halo GeraiExpress, saya dari ${tenant.name} (${tenant.slug}).${inv ? ` INV ${inv.toUpperCase()}.` : ""} Kendala: `
  return { href: `https://wa.me/${support.whatsapp}?text=${encodeURIComponent(text)}`, target: "_blank", rel: "noopener noreferrer" }
}
