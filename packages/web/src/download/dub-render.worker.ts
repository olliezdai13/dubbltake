/**
 * Makes a dub's video off the page: decoding the scene, drawing the badge on
 * every frame, and encoding, so the game's screens stay smooth and the page
 * being busy doesn't slow it down. One worker per video; dub-render-client.ts
 * is the other end.
 *
 * The page mixes the sound first (OfflineAudioContext isn't in workers) and
 * draws the badge (fonts load reliably there): the worker asks for it once it
 * knows the output size.
 */

import type { MetadataTags } from "mediabunny"
import type { PlacedLogo, Rect } from "./dub-logo"
import type { DubVideoOptions, MixedAudio } from "./mux-dub"

/** From the page. */
export type DubWorkerRequest =
  | { type: "render"; video: Uint8Array; audio: MixedAudio; tags: MetadataTags; options: DubVideoOptions }
  | { type: "logo"; image: ImageBitmap; at: Rect }

/** To the page. */
export type DubWorkerReply =
  | { type: "progress"; done: number }
  | { type: "logo"; width: number; height: number }
  | { type: "done"; file: Blob }
  | { type: "error"; message: string }

const scope = self as unknown as Worker
const reply = (message: DubWorkerReply) => scope.postMessage(message)

let logoWaiting: ((logo: PlacedLogo) => void) | null = null

scope.onmessage = (event: MessageEvent<DubWorkerRequest>) => {
  const request = event.data
  if (request.type === "logo") {
    logoWaiting?.({ image: request.image, at: request.at })
    logoWaiting = null
    return
  }
  void render(request)
}

async function render({ video, audio, tags, options }: Extract<DubWorkerRequest, { type: "render" }>): Promise<void> {
  try {
    const mux = await import("./mux-dub")
    await mux.prepareAudioEncoder(audio.channels.length, audio.sampleRate)
    const file = await mux.muxDub({
      video,
      audio,
      tags,
      options,
      logo: (width, height) =>
        new Promise<PlacedLogo>((resolve) => {
          logoWaiting = resolve
          reply({ type: "logo", width, height })
        }),
      onProgress: (done) => reply({ type: "progress", done }),
    })
    reply({ type: "done", file })
  } catch (e) {
    reply({ type: "error", message: e instanceof Error ? e.message : String(e) })
  }
}
