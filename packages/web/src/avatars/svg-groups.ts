/**
 * Pulls a named top-level group out of a part file, as markup.
 *
 * Plain string scanning rather than DOMParser, so it runs the same in the
 * browser and in tests. Part files are our own bundled SVGs, never input
 * from a peer.
 */

const ID_ATTR = /\sid\s*=\s*("[^"]*"|'[^']*')/g

/** Drops every `id` attribute: many avatars share a page, so ids would clash. */
export function stripIds(markup: string): string {
  return markup.replace(ID_ATTR, "")
}

/**
 * The `<g id="...">` with this id, its id attributes (and those of everything
 * inside it) removed, or null if the file has no such group. Nested groups
 * inside it are kept whole.
 */
export function extractGroup(svg: string, id: string): string | null {
  const open = new RegExp(`<g\\b[^>]*\\sid\\s*=\\s*(["'])${escapeRegExp(id)}\\1[^>]*>`)
  const match = open.exec(svg)
  if (!match) return null
  const openTag = match[0]
  if (openTag.endsWith("/>")) return stripIds(openTag)

  // Find the matching </g>, counting groups opened inside it.
  const tags = /<g\b[^>]*>|<\/g\s*>/g
  tags.lastIndex = match.index + openTag.length
  let depth = 1
  for (let tag = tags.exec(svg); tag; tag = tags.exec(svg)) {
    if (tag[0].startsWith("</")) depth--
    else if (!tag[0].endsWith("/>")) depth++
    if (depth === 0) return stripIds(svg.slice(match.index, tag.index + tag[0].length))
  }
  return null
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
