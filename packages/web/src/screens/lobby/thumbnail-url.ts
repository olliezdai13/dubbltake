/**
 * Blob URLs for thumbnails held as bytes (ClientView.thumbnails), one per
 * bytes object, made once. They're never revoked: a thumbnail is a few
 * tens of KB, a room has at most a handful, and the scene cache keeps the
 * bytes for the page's life anyway.
 */

const urls = new WeakMap<Uint8Array, string>()

export function thumbnailUrl(bytes: Uint8Array | undefined): string | null {
  if (!bytes) return null
  let url = urls.get(bytes)
  if (!url) {
    url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/jpeg" }))
    urls.set(bytes, url)
  }
  return url
}
