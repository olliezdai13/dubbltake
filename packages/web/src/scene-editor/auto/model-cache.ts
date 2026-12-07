/**
 * Downloads a model file once and keeps it in this browser's Cache Storage,
 * so the next scene starts at once. Only model files are fetched: nothing
 * about the user's video is sent anywhere.
 */

const CACHE_NAME = "dubbltake-models-v1"

export async function fetchModel(url: string, onProgress: (done: number) => void): Promise<ArrayBuffer> {
  const cache = await openCache()
  const cached = await cache?.match(url)
  if (cached) {
    onProgress(1)
    return cached.arrayBuffer()
  }

  const response = await fetch(url, { mode: "cors" })
  if (!response.ok || !response.body) throw new Error(`Couldn't download the voice separator (${response.status}).`)
  const total = Number(response.headers.get("Content-Length")) || 0
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    if (total) onProgress(Math.min(1, loaded / total))
  }
  const bytes = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  onProgress(1)
  // Keeping it is a bonus: a full disk or a private window just means downloading again next time.
  await cache?.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } })).catch(() => {})
  return bytes.buffer
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(CACHE_NAME)
  } catch {
    return null
  }
}
