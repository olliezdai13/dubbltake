/**
 * libopus compiled to WebAssembly (the plain, no-SIMD build from the
 * @evan/opus package), for browsers that can't encode or decode Opus
 * themselves: Safari on iPhone has no WebCodecs AudioEncoder before iOS 26,
 * and its decodeAudioData can't read Ogg Opus. Chrome and Firefox never
 * load it.
 *
 * The module is self-contained: it imports nothing but a few no-op system
 * calls. This wraps the C API directly. Instantiate it with the module's
 * bytes: opus-worker.ts fetches them in the browser, tests read the file.
 */

interface OpusExports {
  memory: WebAssembly.Memory
  _initialize?: () => void
  malloc(size: number): number
  free(ptr: number): void
  opus_strerror(code: number): number
  opus_encoder_get_size(channels: number): number
  opus_encoder_init(ptr: number, sampleRate: number, channels: number, application: number): number
  opus_encode(ptr: number, pcm: number, frameSize: number, out: number, maxBytes: number): number
  opus_encoder_ctl_set(ptr: number, request: number, value: number): number
  opus_encoder_ctl_get(ptr: number, request: number): number
  opus_decoder_get_size(channels: number): number
  opus_decoder_init(ptr: number, sampleRate: number, channels: number): number
  opus_decode(ptr: number, data: number, length: number, pcm: number, maxFrameSize: number, fec: number): number
}

/** Opus always runs at 48 kHz here. */
export const OPUS_RATE = 48_000
/** The longest Opus packet: 120 ms. */
const MAX_FRAME_SAMPLES = 5760
/** Room for a packet: well over what libopus writes (at most 4000 bytes) or a normal stream holds. */
const MAX_PACKET_BYTES = 16_384
/** libopus's recommended limit for one encoded packet. */
const MAX_ENCODED_BYTES = 4000

const APPLICATION_AUDIO = 2049
const SET_BITRATE = 4002
const GET_LOOKAHEAD = 4027

export interface OpusEncoder {
  /** Encodes one frame of 16-bit mono samples (a valid Opus frame size, e.g. 960) into a packet. */
  encode(frame: Int16Array): Uint8Array
  /** Samples at 48 kHz the decoder should skip at the start: the encoder's look-ahead. */
  readonly lookahead: number
  free(): void
}

export interface OpusDecoder {
  /** Decodes one packet into interleaved 16-bit samples. */
  decode(packet: Uint8Array): Int16Array
  free(): void
}

export interface OpusWasm {
  createEncoder(bitrate: number): OpusEncoder
  createDecoder(channels: number): OpusDecoder
}

export async function instantiateOpus(bytes: BufferSource): Promise<OpusWasm> {
  let wasm!: OpusExports
  const { instance } = await WebAssembly.instantiate(bytes, {
    wasi_snapshot_preview1: { fd_seek: () => 0, fd_write: () => 0, fd_close: () => 0, proc_exit: () => {} },
    // Views of memory are made fresh for each call, so growth needs no action.
    env: { emscripten_notify_memory_growth: () => {} },
  })
  wasm = instance.exports as unknown as OpusExports
  wasm._initialize?.()

  // Scratch space for one call's input and output, reused.
  const pcmPtr = wasm.malloc(MAX_FRAME_SAMPLES * 2 * 2)
  const packetPtr = wasm.malloc(MAX_PACKET_BYTES)
  const check = (code: number): number => {
    if (code >= 0) return code
    const bytes = new Uint8Array(wasm.memory.buffer)
    let message = ""
    for (let p = wasm.opus_strerror(code); bytes[p] !== 0; p++) message += String.fromCharCode(bytes[p])
    throw new Error(`Opus: ${message}`)
  }

  return {
    createEncoder(bitrate) {
      const ptr = wasm.malloc(wasm.opus_encoder_get_size(1))
      try {
        check(wasm.opus_encoder_init(ptr, OPUS_RATE, 1, APPLICATION_AUDIO))
        check(wasm.opus_encoder_ctl_set(ptr, SET_BITRATE, bitrate))
      } catch (e) {
        wasm.free(ptr)
        throw e
      }
      return {
        lookahead: wasm.opus_encoder_ctl_get(ptr, GET_LOOKAHEAD),
        encode(frame) {
          new Int16Array(wasm.memory.buffer, pcmPtr, frame.length).set(frame)
          const length = check(wasm.opus_encode(ptr, pcmPtr, frame.length, packetPtr, MAX_ENCODED_BYTES))
          return new Uint8Array(wasm.memory.buffer, packetPtr, length).slice()
        },
        free: () => wasm.free(ptr),
      }
    },
    createDecoder(channels) {
      const ptr = wasm.malloc(wasm.opus_decoder_get_size(channels))
      try {
        check(wasm.opus_decoder_init(ptr, OPUS_RATE, channels))
      } catch (e) {
        wasm.free(ptr)
        throw e
      }
      return {
        decode(packet) {
          if (packet.length > MAX_PACKET_BYTES) throw new Error("Opus: packet too large")
          new Uint8Array(wasm.memory.buffer, packetPtr, packet.length).set(packet)
          const frames = check(wasm.opus_decode(ptr, packetPtr, packet.length, pcmPtr, MAX_FRAME_SAMPLES, 0))
          return new Int16Array(wasm.memory.buffer, pcmPtr, frames * channels).slice()
        },
        free: () => wasm.free(ptr),
      }
    },
  }
}
