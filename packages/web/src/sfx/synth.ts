/**
 * Placeholder sounds, made with WebAudio so the game has audio before the
 * real files exist. Each recipe schedules a short sound on `out` starting
 * at `t`, and returns how long it lasts in seconds. They're deliberately
 * simple; drop a file into public/sfx/ to replace any of them.
 */

import type { SfxSlot } from "./slots"

type Recipe = (ctx: AudioContext, out: AudioNode, t: number) => number

function tone(
  ctx: AudioContext,
  out: AudioNode,
  t: number,
  opts: { type?: OscillatorType; from: number; to?: number; dur: number; gain?: number; attack?: number },
): void {
  const osc = ctx.createOscillator()
  const env = ctx.createGain()
  osc.type = opts.type ?? "sine"
  osc.frequency.setValueAtTime(opts.from, t)
  if (opts.to !== undefined) osc.frequency.exponentialRampToValueAtTime(opts.to, t + opts.dur)
  const peak = opts.gain ?? 0.4
  const attack = opts.attack ?? 0.005
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(peak, t + attack)
  env.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur)
  osc.connect(env).connect(out)
  osc.start(t)
  osc.stop(t + opts.dur + 0.02)
}

let noiseBuffer: AudioBuffer | null = null

function noise(
  ctx: AudioContext,
  out: AudioNode,
  t: number,
  opts: { dur: number; gain?: number; filter?: BiquadFilterType; freq: number; freqTo?: number; q?: number; attack?: number },
): GainNode {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  const src = ctx.createBufferSource()
  src.buffer = noiseBuffer
  src.loop = true
  const filter = ctx.createBiquadFilter()
  filter.type = opts.filter ?? "bandpass"
  filter.frequency.setValueAtTime(opts.freq, t)
  if (opts.freqTo !== undefined) filter.frequency.exponentialRampToValueAtTime(opts.freqTo, t + opts.dur)
  filter.Q.value = opts.q ?? 1
  const env = ctx.createGain()
  const peak = opts.gain ?? 0.3
  const attack = opts.attack ?? 0.01
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(peak, t + attack)
  env.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur)
  src.connect(filter).connect(env).connect(out)
  src.start(t)
  src.stop(t + opts.dur + 0.02)
  return env
}

const RECIPES: Record<SfxSlot, Recipe> = {
  click: (ctx, out, t) => {
    tone(ctx, out, t, { type: "square", from: 700, to: 500, dur: 0.05, gain: 0.12 })
    return 0.06
  },
  clack: (ctx, out, t) => {
    // A dry studio switch: a tight burst of filtered noise over a low thump.
    noise(ctx, out, t, { dur: 0.035, freq: 2600, q: 2.5, gain: 0.5, attack: 0.001 })
    tone(ctx, out, t, { type: "triangle", from: 180, to: 60, dur: 0.06, gain: 0.35, attack: 0.001 })
    return 0.07
  },
  join: (ctx, out, t) => {
    tone(ctx, out, t, { type: "triangle", from: 523, dur: 0.16, gain: 0.35 })
    tone(ctx, out, t + 0.11, { type: "triangle", from: 784, dur: 0.24, gain: 0.35 })
    return 0.36
  },
  "vote-land": (ctx, out, t) => {
    tone(ctx, out, t, { from: 320, to: 80, dur: 0.22, gain: 0.6 })
    noise(ctx, out, t, { dur: 0.06, freq: 2500, gain: 0.2 })
    return 0.24
  },
  "score-tick": (ctx, out, t) => {
    tone(ctx, out, t, { type: "square", from: 1400, dur: 0.03, gain: 0.08 })
    return 0.04
  },
  "countdown-tick": (ctx, out, t) => {
    // Film leaders beep at 1 kHz.
    tone(ctx, out, t, { from: 1000, dur: 0.12, gain: 0.3, attack: 0.002 })
    return 0.13
  },
  "projector-rattle": (ctx, out, t) => {
    const dur = 3
    for (let s = 0; s < dur; s += 1 / 18) noise(ctx, out, t + s, { dur: 0.03, freq: 1800, q: 3, gain: 0.14, attack: 0.002 })
    noise(ctx, out, t, { dur, filter: "lowpass", freq: 300, gain: 0.05, attack: 0.2 })
    return dur
  },
  curtain: (ctx, out, t) => {
    noise(ctx, out, t, { dur: 0.8, filter: "lowpass", freq: 400, freqTo: 1800, gain: 0.25, attack: 0.2 })
    return 0.8
  },
  drumroll: (ctx, out, t) => {
    const dur = 2
    for (let s = 0; s < dur; s += 0.045) {
      const swell = 0.06 + 0.16 * (s / dur)
      noise(ctx, out, t + s, { dur: 0.05, freq: 900, q: 0.8, gain: swell, attack: 0.002 })
    }
    noise(ctx, out, t + dur, { dur: 0.5, freq: 3000, q: 0.5, gain: 0.35, attack: 0.002 })
    tone(ctx, out, t + dur, { from: 120, to: 50, dur: 0.4, gain: 0.6 })
    return dur + 0.5
  },
  fanfare: (ctx, out, t) => {
    const notes = [523, 659, 784, 1047]
    notes.forEach((f, i) => tone(ctx, out, t + i * 0.12, { type: "sawtooth", from: f, dur: i === 3 ? 0.7 : 0.16, gain: 0.14 }))
    tone(ctx, out, t + 0.36, { type: "sawtooth", from: 784, dur: 0.7, gain: 0.08 })
    return 1.1
  },
  whoosh: (ctx, out, t) => {
    noise(ctx, out, t, { dur: 0.35, freq: 400, freqTo: 3000, q: 1.2, gain: 0.2, attack: 0.12 })
    return 0.35
  },
}

/** Plays the placeholder for `slot` now. Returns a function that cuts it short. */
export function playSynth(ctx: AudioContext, slot: SfxSlot, destination: AudioNode, volume = 1): () => void {
  const out = ctx.createGain()
  out.gain.value = volume
  out.connect(destination)
  RECIPES[slot](ctx, out, ctx.currentTime + 0.005)
  return () => {
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.02)
    window.setTimeout(() => out.disconnect(), 200)
  }
}
