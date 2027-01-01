import { expect, it } from "vitest"
import { barLine } from "../../src/labels/build"

it("the destination bar leads with the kecamatan and ends with the postcode once (DEC-414)", () => {
  expect(barLine("KETAJEN, GEDANGAN, SIDOARJO, JAWA TIMUR", "61254")).toBe("KEC. GEDANGAN · SIDOARJO · JAWA TIMUR 61254")
  expect(barLine("Dago, Kec. Coblong, Kota Bandung 40135", "40135")).toBe("KEC. COBLONG · KOTA BANDUNG 40135")
  expect(barLine("Coblong, Kota Bandung", "")).toBe("COBLONG · KOTA BANDUNG")
  expect(barLine("", "40135")).toBe("40135")
})
