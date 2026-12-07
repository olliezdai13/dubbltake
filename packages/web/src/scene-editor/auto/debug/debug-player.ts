/** Playback for the debug view (AutoDebug.tsx): one buffer at a time, from any point, with its position for the playhead. */

/** Plays one buffer from a time, and says where it is. One sound at a time. */
export class DebugPlayer {
  private ctx: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  private startedAt = 0
  private from = 0
  private to = Infinity

  play(buffer: AudioBuffer, from: number, to?: number): void {
    this.stop()
    this.ctx ??= new AudioContext()
    void this.ctx.resume()
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.ctx.destination)
    const start = Math.max(0, Math.min(from, buffer.duration))
    source.start(0, start, to !== undefined ? Math.max(0.01, to - start) : undefined)
    source.onended = () => {
      if (this.source === source) this.source = null
    }
    this.source = source
    this.startedAt = this.ctx.currentTime
    this.from = start
    this.to = to ?? buffer.duration
  }

  stop(): void {
    this.source?.stop()
    this.source = null
  }

  /** Seconds into the scene while playing, else null. */
  time(): number | null {
    if (!this.source || !this.ctx) return null
    return Math.min(this.to, this.from + this.ctx.currentTime - this.startedAt)
  }

  close(): void {
    this.stop()
    void this.ctx?.close()
    this.ctx = null
  }
}
