/** Scenes for the library's tests. Test double only: not exported from the package index. */

import { strToU8 } from "fflate"
import { MEDIA_TYPES, SCENE_FORMAT_VERSION, type SceneManifest } from "../scene.js"
import { createScenePackage, describeMediaFile, describeThumbnail, type ScenePackage } from "../scene-package.js"

/** A scene. Scenes with the same `video` share that file. */
export async function libraryScene(id: string, options: { video?: string; line?: string; modifiedAt?: string; bigVideo?: number } = {}): Promise<ScenePackage> {
  const video = options.bigVideo ? new Uint8Array(options.bigVideo).fill(7) : strToU8(options.video ?? `video of ${id}`)
  const voice = strToU8(`voice of ${id}`)
  const noVoice = strToU8(`no voice of ${id}`)
  const thumb = strToU8(`thumb of ${id}`)
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id,
    title: `Scene ${id}`,
    media: {
      original: await describeMediaFile("original.mp4", MEDIA_TYPES.video, video, 10_000),
      voice: await describeMediaFile("voice.opus", MEDIA_TYPES.opus, voice, 10_000),
      noVoice: await describeMediaFile("no-voice.opus", MEDIA_TYPES.opus, noVoice, 10_000),
    },
    thumbnail: await describeThumbnail(thumb, 480, 270, 0),
    roles: [
      { id: "a", name: "Ada" },
      { id: "b", name: "Bo" },
    ],
    clips: [
      { id: "c1", roleId: "a", startMs: 1000, endMs: 2000, line: options.line ?? "Hello" },
      { id: "c2", roleId: "b", startMs: 3000, endMs: 4000, line: "Hi" },
    ],
    ...(options.modifiedAt && { modifiedAt: options.modifiedAt }),
  }
  return createScenePackage(manifest, [video, voice, noVoice, thumb])
}

