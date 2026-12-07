/**
 * Placeholder media for the mocks, made in the browser so no media file is ever
 * committed: a video of a title card with the scene time on it, silent audio
 * stems, and silent takes. The real screens then open the scene the way they
 * open one from the host (useStudio, the reveal), so the desk, watch-along and
 * reveal all render.
 *
 * WAV is used for the audio: every browser decodes it, whatever type the
 * manifest says. The video is H.264 in MP4 if this browser can encode it, or
 * VP8 in WebM if not.
 */

import { MEDIA_KEYS, type ScenePackage } from "@dubbltake/shared"
import { manifestOnlyPackage, type MockScene } from "./mock-game"

const WIDTH = 640
const HEIGHT = 360
/** A frame a second is plenty for a placeholder, and keeps encoding quick. */
const FPS = 2
const SAMPLE_RATE = 8_000

/** A silent mono WAV, `durationMs` long. */
export function silentWav(durationMs: number, sampleRate = SAMPLE_RATE): Uint8Array {
  const samples = Math.max(1, Math.round((durationMs / 1000) * sampleRate))
  const dataBytes = samples * 2
  const bytes = new Uint8Array(44 + dataBytes)
  const view = new DataView(bytes.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, "RIFF")
  view.setUint32(4, 36 + dataBytes, true)
  text(8, "WAVE")
  text(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, "data")
  view.setUint32(40, dataBytes, true)
  return bytes
}

/** A video of the scene's title card, with the time ticking and whose line it is. */
async function placeholderVideo(scene: MockScene): Promise<Uint8Array> {
  const mb = await import("mediabunny")
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("No 2D canvas")
  // Software encoding: the gallery has several frames each encoding at once, and doing that on the
  // GPU's hardware encoder can crash Chrome's GPU process on macOS. The video is tiny, so it's cheap.
  const hardwareAcceleration = "prefer-software" as const
  const avc = await mb.canEncodeVideo("avc", { width: WIDTH, height: HEIGHT, hardwareAcceleration })
  const output = new mb.Output({
    format: avc ? new mb.Mp4OutputFormat({ fastStart: "in-memory" }) : new mb.WebMOutputFormat(),
    target: new mb.BufferTarget(),
  })
  const source = new mb.CanvasSource(canvas, { codec: avc ? "avc" : "vp8", bitrate: mb.QUALITY_LOW, keyFrameInterval: 1, hardwareAcceleration })
  output.addVideoTrack(source, { frameRate: FPS })
  await output.start()

  const { manifest } = scene
  const roleName = new Map(manifest.roles.map((r) => [r.id, r.name]))
  const frames = Math.ceil((scene.spec.durationMs / 1000) * FPS)
  for (let i = 0; i < frames; i++) {
    const ms = (i * 1000) / FPS
    const speaking = manifest.clips.find((c) => c.startMs <= ms && ms < c.endMs)
    drawFrame(ctx, manifest.title, ms, speaking ? (roleName.get(speaking.roleId) ?? "") : null)
    await source.add(i / FPS, 1 / FPS)
  }
  await output.finalize()
  const buffer = output.target.buffer
  if (!buffer) throw new Error("The placeholder video came out empty")
  return new Uint8Array(buffer)
}

function drawFrame(ctx: OffscreenCanvasRenderingContext2D, title: string, ms: number, speaker: string | null) {
  ctx.fillStyle = "#2b2d42"
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  // Film-strip edges, so it reads as a placeholder at a glance.
  ctx.fillStyle = "#15161f"
  ctx.fillRect(0, 0, WIDTH, 28)
  ctx.fillRect(0, HEIGHT - 28, WIDTH, 28)
  ctx.fillStyle = "#3d405b"
  for (let x = 12; x < WIDTH; x += 40) {
    ctx.fillRect(x, 8, 20, 12)
    ctx.fillRect(x, HEIGHT - 20, 20, 12)
  }
  ctx.textAlign = "center"
  ctx.fillStyle = "#a8aec2"
  ctx.font = "bold 16px system-ui, sans-serif"
  ctx.fillText("MOCK SCENE (placeholder video)", WIDTH / 2, 70)
  ctx.fillStyle = "#edf2f4"
  ctx.font = "bold 24px system-ui, sans-serif"
  ctx.fillText(title.length > 44 ? `${title.slice(0, 43)}...` : title, WIDTH / 2, 120)
  ctx.fillStyle = "#ffd166"
  ctx.font = "bold 64px system-ui, sans-serif"
  ctx.fillText(`${(ms / 1000).toFixed(1)}s`, WIDTH / 2, 215)
  if (speaker) {
    ctx.fillStyle = "#06d6a0"
    ctx.font = "bold 22px system-ui, sans-serif"
    ctx.fillText(speaker.length > 44 ? `${speaker.slice(0, 43)}...` : speaker, WIDTH / 2, 280)
  }
}

/** Made once per page and scene, as encoding takes a moment. */
const made = new Map<string, Promise<ScenePackage>>()

/**
 * The scene as a package with placeholder media in it, keyed by the
 * scene's mock hash so it matches the game state.
 */
export function placeholderPackage(scene: MockScene): Promise<ScenePackage> {
  const hash = scene.selected.sceneHash
  let pkg = made.get(hash)
  if (!pkg) {
    pkg = makePackage(scene)
    made.set(hash, pkg)
  }
  return pkg
}

async function makePackage(scene: MockScene): Promise<ScenePackage> {
  const { manifest } = scene
  const video = await placeholderVideo(scene)
  const audio = silentWav(scene.spec.durationMs)
  const bytes = { original: video, voice: audio, noVoice: audio }
  const files = new Map(MEDIA_KEYS.map((key) => [manifest.media[key].sha256, bytes[key]] as const))
  // A stand-in thumbnail, so the package is whole (keeping it in a library needs every file).
  if (manifest.thumbnail) files.set(manifest.thumbnail.sha256, new Uint8Array(1))
  return { ...manifestOnlyPackage(manifest, scene.selected.sceneHash), files }
}

/** The bytes every mock take has: half a second of silence. */
export const SILENT_TAKE = silentWav(500, 16_000)
