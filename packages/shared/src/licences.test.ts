import { describe, expect, it } from "vitest"
import { isLicenceId, LICENCES, licenceTerms } from "./licences.js"

describe("licences", () => {
  it("has public domain (US and UK, and US only), CC0, and every version of CC BY, CC BY-SA, CC BY-NC and CC BY-NC-SA", () => {
    expect(Object.keys(LICENCES)).toHaveLength(23)
    expect(LICENCES["CC-BY-1.0"]).toEqual({
      name: "CC BY 1.0",
      url: "https://creativecommons.org/licenses/by/1.0/",
      attribution: true,
      shareAlike: false,
      nonCommercial: false,
    })
    expect(LICENCES["CC-BY-SA-2.5"]).toMatchObject({ shareAlike: true, nonCommercial: false })
    expect(LICENCES["CC0-1.0"]).toMatchObject({ attribution: false, nonCommercial: false })
    expect(LICENCES["PD-US"]).toMatchObject({ name: "Public domain (US)", attribution: false, shareAlike: false, nonCommercial: false })
  })

  it("has the non-commercial licences, which ask for a credit like CC BY", () => {
    expect(LICENCES["CC-BY-NC-4.0"]).toEqual({
      name: "CC BY-NC 4.0",
      url: "https://creativecommons.org/licenses/by-nc/4.0/",
      attribution: true,
      shareAlike: false,
      nonCommercial: true,
    })
    expect(LICENCES["CC-BY-NC-SA-1.0"]).toMatchObject({
      name: "CC BY-NC-SA 1.0",
      url: "https://creativecommons.org/licenses/by-nc-sa/1.0/",
      attribution: true,
      shareAlike: true,
      nonCommercial: true,
    })
  })

  it("knows only those ids", () => {
    for (const id of ["CC-BY-4.0", "PD-US-UK", "PD-US", "CC-BY-NC-4.0", "CC-BY-NC-SA-3.0"]) expect(isLicenceId(id)).toBe(true)
    for (const id of ["CC-BY-ND-4.0", "CC-BY-NC-ND-4.0", "CC-BY-NC-ND-2.5", "CC-BY-NC-3.0-IGO", "cc-by-nc-4.0", "toString", "", 4, null]) {
      expect(isLicenceId(id)).toBe(false)
    }
  })

  it("puts share-alike and non-commercial into the credit's terms", () => {
    expect(licenceTerms(LICENCES["CC-BY-4.0"])).toEqual([])
    expect(licenceTerms(LICENCES["CC-BY-NC-SA-4.0"])).toEqual(["Dubs of this scene are shared under the same licence.", "Non-commercial use only."])
    expect(licenceTerms(LICENCES["CC-BY-NC-2.0"])).toEqual(["Non-commercial use only."])
  })
})
