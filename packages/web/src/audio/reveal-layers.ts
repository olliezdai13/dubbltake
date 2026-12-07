/**
 * Turns a reveal mix (revealMix, in the shared package) into audio layers:
 * the no-voice stem throughout, the voice stem where the mix says, and each
 * take from its own start time. Both the live reveal (RevealPlayer) and the
 * downloaded dub (render-dub.ts) play these, so they sound the same.
 */

import type { RevealMix } from "@dubbltake/shared"
import type { AudioLayer } from "./scene-player"

export interface SceneStems {
  voice: AudioBuffer
  noVoice: AudioBuffer
}

/**
 * The layers for `mix`. `takeFor` gives a take's decoded audio by sha256;
 * takes it hasn't got are left out, so their lines are silent.
 */
export function revealLayers(
  mix: RevealMix,
  stems: SceneStems,
  takeFor: (sha256: string) => AudioBuffer | undefined,
): AudioLayer[] {
  const layers: AudioLayer[] = [{ buffer: stems.noVoice, sceneOffset: 0 }]
  for (const { startSec, endSec } of mix.originalVoice) {
    layers.push({ buffer: stems.voice, sceneOffset: 0, from: startSec, to: endSec })
  }
  for (const { sha256, sceneStartSec } of mix.takes) {
    const buffer = takeFor(sha256)
    if (buffer) layers.push({ buffer, sceneOffset: sceneStartSec })
  }
  return layers
}
