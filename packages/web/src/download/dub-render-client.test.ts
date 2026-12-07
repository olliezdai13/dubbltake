import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DubWorkerUnavailableError, renderInWorker, type DubWorkerPort, type WorkerRenderInput } from "./dub-render-client"
import type { DubWorkerReply, DubWorkerRequest } from "./dub-render.worker"

class FakeWorker implements DubWorkerPort {
  sent: { message: DubWorkerRequest; transfer: Transferable[] }[] = []
  terminated = false
  onmessage: ((event: MessageEvent<DubWorkerReply>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null

  postMessage(message: DubWorkerRequest, transfer: Transferable[]): void {
    this.sent.push({ message, transfer })
  }
  terminate(): void {
    this.terminated = true
  }
  reply(message: DubWorkerReply): void {
    this.onmessage?.({ data: message } as MessageEvent<DubWorkerReply>)
  }
  fail(message: string): void {
    this.onerror?.({ message, preventDefault: () => {} } as unknown as ErrorEvent)
  }
}

const bitmap = { kind: "bitmap" }
let worker: FakeWorker

function input(extra: Partial<WorkerRenderInput> = {}): WorkerRenderInput {
  return {
    video: new Uint8Array([1, 2, 3]),
    audio: { channels: [new Float32Array(4), new Float32Array(4)], sampleRate: 48_000 },
    tags: { title: "A scene (dubbed)" },
    logo: async () => ({ image: {} as CanvasImageSource, at: { x: 16, y: 32, width: 48, height: 16 } }),
    createWorker: () => worker,
    ...extra,
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  worker = new FakeWorker()
  vi.stubGlobal("createImageBitmap", async () => bitmap)
})
afterEach(() => vi.unstubAllGlobals())

describe("renderInWorker", () => {
  it("sends the scene, hands the mix over, and resolves with the file", async () => {
    const job = renderInWorker(input())
    const [{ message, transfer }] = worker.sent
    expect(message.type).toBe("render")
    expect(transfer).toHaveLength(2)
    const file = new Blob(["mp4"])
    worker.reply({ type: "done", file })
    await expect(job).resolves.toBe(file)
    expect(worker.terminated).toBe(true)
  })

  it("passes progress on", async () => {
    const onProgress = vi.fn()
    const job = renderInWorker(input({ onProgress }))
    worker.reply({ type: "progress", done: 0.5 })
    worker.reply({ type: "done", file: new Blob() })
    await job
    expect(onProgress).toHaveBeenCalledWith(0.5)
  })

  it("draws the badge at the size the worker asks for, and hands it over", async () => {
    const logo = vi.fn(input().logo)
    const job = renderInWorker(input({ logo }))
    worker.reply({ type: "logo", width: 640, height: 480 })
    await flush()
    expect(logo).toHaveBeenCalledWith(640, 480)
    const sent = worker.sent[1]
    expect(sent.message).toEqual({ type: "logo", image: bitmap, at: { x: 16, y: 32, width: 48, height: 16 } })
    expect(sent.transfer).toEqual([bitmap])
    worker.reply({ type: "done", file: new Blob() })
    await job
  })

  it("rejects with the worker's error", async () => {
    const job = renderInWorker(input())
    worker.reply({ type: "error", message: "Couldn't read the scene's video." })
    await expect(job).rejects.toThrow("Couldn't read the scene's video.")
    expect(worker.terminated).toBe(true)
  })

  it("says the worker is unavailable when it fails before saying anything", async () => {
    const job = renderInWorker(input())
    worker.fail("failed to load")
    await expect(job).rejects.toBeInstanceOf(DubWorkerUnavailableError)
  })

  it("treats a failure after it started as a render failure, not a missing worker", async () => {
    const job = renderInWorker(input())
    worker.reply({ type: "progress", done: 0.1 })
    worker.fail("out of memory")
    const error = await job.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(DubWorkerUnavailableError)
  })

  it("ends the worker on cancel, and ignores it after", async () => {
    const controller = new AbortController()
    const job = renderInWorker(input({ signal: controller.signal }))
    controller.abort()
    await expect(job).rejects.toBeDefined()
    expect(worker.terminated).toBe(true)
    worker.reply({ type: "done", file: new Blob() })
  })

  it("doesn't start a worker for a render already cancelled", () => {
    const controller = new AbortController()
    controller.abort()
    const createWorker = vi.fn(() => worker)
    expect(() => renderInWorker(input({ signal: controller.signal, createWorker }))).toThrow()
    expect(createWorker).not.toHaveBeenCalled()
  })
})
