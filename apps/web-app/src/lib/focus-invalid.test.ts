import { describe, expect, it, vi } from "vitest"
import { focusFirstInvalid } from "./focus-invalid"

const el = (shown: boolean, role: string | null = null) => ({ getClientRects: () => (shown ? [{}] : []), getAttribute: () => role, scrollIntoView: vi.fn(), focus: vi.fn() })
const root = (invalid: unknown[], errors: unknown[]) => ({ querySelectorAll: (s: string) => (s.includes("aria-invalid") ? invalid : errors) }) as unknown as ParentNode

describe("focusFirstInvalid", () => {
  it("skips the hidden copy of a row and reveals the shown one", () => {
    const [hiddenInput, input, hiddenError, error] = [el(false), el(true), el(false), el(true)]
    focusFirstInvalid(root([hiddenInput, input], [hiddenError, error]))
    expect(error.scrollIntoView).toHaveBeenCalledOnce()
    expect(input.focus).toHaveBeenCalledOnce()
    expect(hiddenError.scrollIntoView).not.toHaveBeenCalled()
    expect(hiddenInput.focus).not.toHaveBeenCalled()
  })

  it("scrolls to an area search without focusing it, and does nothing without errors", () => {
    const area = el(true, "combobox")
    focusFirstInvalid(root([area], []))
    expect(area.scrollIntoView).toHaveBeenCalledOnce()
    expect(area.focus).not.toHaveBeenCalled()
    expect(() => focusFirstInvalid(null)).not.toThrow()
  })
})
