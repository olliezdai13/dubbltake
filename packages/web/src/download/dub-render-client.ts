/**
 * The page's end of dub-render.worker.ts: hands one video to a new worker,
 * passes its progress on, draws the badge when it asks, and ends the
 * worker when the video is done, fails or is cancelled. A worker that
 * can't start at all rejects with DubWorkerUnavailableError, so the caller
 * can make the video on the page instead.
 */

import type { MetadataTags } from "mediabunny"
import type { LogoSource } from "./dub-logo"
import type { DubVideoOptions, MixedAudio } from "./mux-dub"
import type { DubWorkerReply, DubWorkerRequest } from "./dub-render.worker"

/** The worker couldn't start (it failed to load), so nothing was made. */
export class DubWorkerUnavailableError extends Error {}

/** What the client needs of a Worker. Tests pass a fake. */
export interface DubWorkerPort {
  postMessage(message: DubWorkerRequest, transfer: Transferable[]): void
  terminate(): void
  onmessage: ((event: MessageEvent<DubWorkerReply>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

export interface WorkerRenderInput {
  video: Uint8Array
  /** Handed over to the worker: these arrays can't be used after. */
  audio: MixedAudio
  tags: MetadataTags
  options?: DubVideoOptions
  /** Draws the badge on the page; its image is handed to the worker. */
  logo: LogoSource
  onProgress?: (done: number) => void
  signal?: AbortSignal
  /** Defaults to a new dub-render.worker.ts. */
  createWorker?: () => DubWorkerPort
}

/** Whether this browser can make videos in a worker: workers, and canvases and images that work there. */
export function canRenderInWorker(): boolean {
  return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap !== "undefined"
}

function newWorker(): DubWorkerPort {
  return new Worker(new URL("./dub-render.worker.ts", import.meta.url), { type: "module" }) as unknown as DubWorkerPort
}

export function renderInWorker(input: WorkerRenderInput): Promise<Blob> {
  const { signal, onProgress = () => {} } = input
  signal?.throwIfAborted()
  const worker = (input.createWorker ?? newWorker)()

  return new Promise<Blob>((resolve, reject) => {
    // Until the worker says anything, a failure means it never started.
    let heardFrom = false
    let settled = false
    const finish = (outcome: () => void) => {
      if (settled) return
      settled = true
      signal?.removeEventListener("abort", abort)
      worker.terminate()
      outcome()
    }
    const abort = () => finish(() => reject(signal?.reason ?? new DOMException("Aborted", "AbortError")))
    signal?.addEventListener("abort", abort)

    worker.onerror = (event) => {
      event.preventDefault?.()
      const what = event.message || "the worker failed"
      finish(() => reject(heardFrom ? new Error(what) : new DubWorkerUnavailableError(`Couldn't start the video worker: ${what}`)))
    }
    worker.onmessage = (event) => {
      heardFrom = true
      const message = event.data
      switch (message.type) {
        case "progress":
          onProgress(message.done)
          break
        case "logo":
          input.logo(message.width, message.height).then(
            async ({ image, at }) => {
              const bitmap = await createImageBitmap(image as ImageBitmapSource)
              if (!settled) worker.postMessage({ type: "logo", image: bitmap, at }, [bitmap])
            },
            (e: unknown) => finish(() => reject(e)),
          )
          break
        case "done":
          finish(() => resolve(message.file))
          break
        case "error":
          finish(() => reject(new Error(message.message)))
          break
      }
    }

    // The video is copied (the scene keeps its own); the mix is handed over.
    const { audio } = input
    worker.postMessage(
      { type: "render", video: input.video, audio, tags: input.tags, options: input.options ?? {} },
      [...new Set(audio.channels.map((c) => c.buffer as ArrayBuffer))],
    )
  })
}
