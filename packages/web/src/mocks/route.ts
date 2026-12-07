/**
 * The #mocks route: `#mocks` is the index, `#mocks/<id>` the width viewer
 * for one mock, and `#mocks/<id>?bare` just that screen, as the viewer's
 * iframes load it. Options:
 *
 * - `t`: seconds from the phase's content start (its `startsAt`) to show,
 *   instead of the mock's own moment. Negative is the lead-in.
 * - `live`: the clock runs from that moment instead of standing still.
 * - `as`: a player id, to see the screen as someone else.
 * - `sound`: let the sound effects play (quiet otherwise).
 */

export const MOCKS_HASH = "#mocks"

export interface MockRoute {
  /** Null for the index. */
  id: string | null
  bare: boolean
  t: number | null
  live: boolean
  as: string | null
  sound: boolean
}

export function isMocksHash(hash: string): boolean {
  return hash === MOCKS_HASH || hash.startsWith(`${MOCKS_HASH}/`) || hash.startsWith(`${MOCKS_HASH}?`)
}

export function parseMockRoute(hash: string): MockRoute {
  const rest = hash.slice(MOCKS_HASH.length).replace(/^\//, "")
  const [path, query = ""] = rest.split("?")
  const params = new URLSearchParams(query)
  const t = params.get("t")
  const seconds = t === null || t.trim() === "" ? null : Number(t)
  return {
    id: path ? decodeURIComponent(path) : null,
    bare: params.has("bare"),
    t: seconds !== null && Number.isFinite(seconds) ? seconds : null,
    live: params.has("live"),
    as: params.get("as") || null,
    sound: params.has("sound"),
  }
}

export function mockHash(route: Partial<MockRoute> & { id: string | null }): string {
  if (!route.id) return MOCKS_HASH
  const params = new URLSearchParams()
  if (route.bare) params.set("bare", "")
  if (route.t !== null && route.t !== undefined) params.set("t", String(route.t))
  if (route.live) params.set("live", "")
  if (route.as) params.set("as", route.as)
  if (route.sound) params.set("sound", "")
  const query = params.toString().replace(/=(&|$)/g, "$1")
  return `${MOCKS_HASH}/${encodeURIComponent(route.id)}${query ? `?${query}` : ""}`
}
