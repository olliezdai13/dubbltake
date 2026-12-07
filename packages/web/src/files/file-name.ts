/** Longest base name we hand the browser, well under every OS's limit. */
const MAX_BASE_NAME = 120

/**
 * A scene's title as a file name, kept as typed ("The Night Ferry"),
 * minus the characters Windows, macOS or Linux won't take in a file name.
 * Falls back to `fallback` (e.g. the scene id) if nothing usable is left.
 */
export function fileBaseName(title: string, fallback: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_BASE_NAME)
    // Windows drops trailing dots and spaces, and a leading dot hides the file.
    .replace(/^[.\s]+|[.\s]+$/g, "")
  return name || fallback
}
