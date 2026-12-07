/**
 * The licences a scene may carry: public domain in both the US and the UK,
 * public domain in the US only, CC0, and every version of CC BY, CC BY-SA, CC
 * BY-NC and CC BY-NC-SA. Ids are SPDX ids, except PD-US-UK and PD-US, which are
 * ours. Adding a licence is one row.
 *
 * PD-US is for works public domain in the US whose UK status is unclear or
 * still in copyright (say, a US film published without a copyright notice).
 * It's published on the owner's call, accepting it may have to be taken down.
 *
 * Non-commercial (NC) licences are allowed because Dubbltake is and stays
 * non-commercial. If that ever changes, every NC scene must be pulled
 * (`nonCommercial` finds them). No-derivatives (ND) licences are never here, so
 * a scene under one can't be described, let alone published: a dub is a
 * derivative.
 */

export interface Licence {
  /** Short display name, e.g. "CC BY 4.0". */
  name: string
  /** The licence itself, for credits. */
  url: string
  /** The credit must name the author. */
  attribution: boolean
  /** Adaptations, so dubs too, must be shared under the same licence. */
  shareAlike: boolean
  /** No commercial use, of the scene or of dubs made from it. */
  nonCommercial: boolean
}

const CC_VERSIONS = ["1.0", "2.0", "2.5", "3.0", "4.0"] as const
type CcVersion = (typeof CC_VERSIONS)[number]

/** The CC licence kinds we take, as in their URLs. Every one exists in every version above (SPDX). */
type CcKind = "by" | "by-sa" | "by-nc" | "by-nc-sa"

export type LicenceId = "PD-US-UK" | "PD-US" | "CC0-1.0" | `CC-${Uppercase<CcKind>}-${CcVersion}`

function ccLicences(kind: CcKind): Record<string, Licence> {
  const code = kind.toUpperCase()
  return Object.fromEntries(
    CC_VERSIONS.map((v) => [
      `CC-${code}-${v}`,
      {
        name: `CC ${code} ${v}`,
        url: `https://creativecommons.org/licenses/${kind}/${v}/`,
        attribution: true,
        shareAlike: kind.endsWith("-sa"),
        nonCommercial: kind.includes("-nc"),
      },
    ]),
  )
}

export const LICENCES: Readonly<Record<LicenceId, Licence>> = {
  "PD-US-UK": {
    name: "Public domain (US and UK)",
    url: "https://creativecommons.org/publicdomain/mark/1.0/",
    attribution: false,
    shareAlike: false,
    nonCommercial: false,
  },
  "PD-US": {
    name: "Public domain (US)",
    url: "https://creativecommons.org/publicdomain/mark/1.0/",
    attribution: false,
    shareAlike: false,
    nonCommercial: false,
  },
  "CC0-1.0": {
    name: "CC0 1.0",
    url: "https://creativecommons.org/publicdomain/zero/1.0/",
    attribution: false,
    shareAlike: false,
    nonCommercial: false,
  },
  ...ccLicences("by"),
  ...ccLicences("by-sa"),
  ...ccLicences("by-nc"),
  ...ccLicences("by-nc-sa"),
} as Record<LicenceId, Licence>

export function isLicenceId(value: unknown): value is LicenceId {
  return typeof value === "string" && Object.hasOwn(LICENCES, value)
}

/** What a licence asks of people using the scene, each a short sentence for credits, on screen and in downloaded dubs. */
export function licenceTerms(licence: Licence): string[] {
  const terms: string[] = []
  if (licence.shareAlike) terms.push("Dubs of this scene are shared under the same licence.")
  if (licence.nonCommercial) terms.push("Non-commercial use only.")
  return terms
}
