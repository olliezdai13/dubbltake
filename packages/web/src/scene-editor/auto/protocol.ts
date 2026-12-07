/** Messages between the automatic scene maker (auto-scene.ts) and its worker (auto-scene.worker.ts). */

import type { TimeRange } from "../detect-speech"
import type { Word } from "./script-lines"

export type AutoStage = "separator-download" | "separate" | "speech-download" | "transcribe" | "speakers"

/** Where a model ran. */
export type Backend = "webgpu" | "wasm"

export type WorkerRequest =
  | {
      type: "separate"
      id: number
      /** 44.1 kHz stereo, the rate the separator works at. */
      left: Float32Array
      right: Float32Array
    }
  | {
      type: "script"
      id: number
      /** The voices stem, 16 kHz mono, the rate the speech models work at. */
      voice: Float32Array
      /** Where there's sound in it (detect-speech.ts), in seconds. */
      speech: TimeRange[]
      /** How many people speak, if the user said. Null to work it out. */
      speakers: number | null
    }
  // The debug view (debug/AutoDebug.tsx) runs the script's steps one at a time:
  | {
      /** Whisper's words, before any lines are made. */
      type: "transcribe"
      id: number
      voice: Float32Array
      speech: TimeRange[]
    }
  | {
      /** A voice print for each range. */
      type: "prints"
      id: number
      voice: Float32Array
      ranges: TimeRange[]
    }

export interface ScriptResultLine {
  start: number
  end: number
  text: string
  speaker: number
}

export type WorkerResponse =
  | { type: "progress"; id: number; stage: AutoStage; done: number }
  | { type: "separated"; id: number; left: Float32Array; right: Float32Array; backend: Backend }
  | { type: "script"; id: number; lines: ScriptResultLine[]; speakers: number }
  | { type: "transcribed"; id: number; windows: TimeRange[]; words: Word[]; backend: Backend }
  | { type: "prints"; id: number; prints: (Float32Array | null)[] }
  | { type: "error"; id: number; message: string }
