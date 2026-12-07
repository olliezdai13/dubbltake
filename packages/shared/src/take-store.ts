/**
 * A player's own latest take of each line, as files, so the host can fetch them
 * by hash over the files channel. Only the latest take of a clip is kept:
 * re-recording drops the one before. In memory only, and cleared when a round
 * starts or the player leaves.
 */
export class TakeStore {
  private readonly byClip = new Map<string, { sha256: string; bytes: Uint8Array }>()

  /** Keeps a take of a clip, replacing any earlier one. */
  put(clipId: string, sha256: string, bytes: Uint8Array): void {
    this.byClip.set(clipId, { sha256, bytes })
  }

  /** A take's file by hash, for serving to the host. */
  get(sha256: string): Uint8Array | undefined {
    for (const take of this.byClip.values()) if (take.sha256 === sha256) return take.bytes
    return undefined
  }

  clear(): void {
    this.byClip.clear()
  }
}
