import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { SectionCard } from "./page"

describe("SectionCard", () => {
  const html = (children: ReactNode) => renderToStaticMarkup(createElement(SectionCard, { title: "Webhook", children }))
  const body = 'data-slot="card-content"'
  const divider = "border-b border-slate-200/70"

  it("is its header alone, without a line under it, when it has nothing to show", () => {
    for (const none of [null, undefined, false]) {
      expect(html(none), String(none)).not.toContain(body)
      expect(html(none), String(none)).not.toContain(divider)
    }
  })

  it("shows its content under a line", () => {
    expect(html("Isi")).toContain(body)
    expect(html("Isi")).toContain(divider)
  })
})
