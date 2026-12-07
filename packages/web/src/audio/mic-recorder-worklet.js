/**
 * AudioWorklet processor that captures mic samples and stamps each chunk
 * with the AudioContext frame of its first sample. Because playback is
 * scheduled on the same clock, a dub can be cut to the exact frames that
 * line up with the scene, with no guessing about when recording "really"
 * started (which MediaRecorder can't tell us).
 *
 * Plain JS: worklet modules are loaded by URL and run outside the bundle.
 */

const CHUNK_FRAMES = 4096

class MicCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.capturing = false
    this.buffer = new Float32Array(CHUNK_FRAMES)
    this.length = 0
    this.bufferStartFrame = 0
    this.port.onmessage = (event) => {
      if (event.data === "start") {
        this.length = 0
        this.capturing = true
      } else if (event.data === "stop") {
        this.flush()
        this.capturing = false
        this.port.postMessage({ type: "stopped" })
      }
    }
  }

  process(inputs) {
    const samples = inputs[0]?.[0]
    if (!this.capturing) return true
    // A missing input, or a skipped quantum, breaks contiguity: close the chunk.
    if (!samples || (this.length > 0 && currentFrame !== this.bufferStartFrame + this.length)) this.flush()
    if (!samples) return true
    if (this.length + samples.length > this.buffer.length) this.flush()
    if (this.length === 0) this.bufferStartFrame = currentFrame
    this.buffer.set(samples, this.length)
    this.length += samples.length
    return true
  }

  flush() {
    if (this.length === 0) return
    const samples = this.buffer.slice(0, this.length)
    this.port.postMessage({ type: "chunk", startFrame: this.bufferStartFrame, samples }, [samples.buffer])
    this.length = 0
  }
}

registerProcessor("mic-capture", MicCaptureProcessor)
