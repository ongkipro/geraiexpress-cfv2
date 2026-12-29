import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { PaymentState } from "./issued-panel"

it("an issued parcel with nothing due at the counter is not called unpaid", () => {
  const badge = (paid: boolean, dueIdr: number) => renderToStaticMarkup(createElement(PaymentState, { paid, dueIdr })).replace(/<[^>]+>/g, "")
  expect(badge(true, 12_500)).toBe("Lunas")
  expect(badge(false, 12_500)).toBe("Belum dibayar")
  expect(badge(false, 0)).toBe("Tanpa tagihan")
})
