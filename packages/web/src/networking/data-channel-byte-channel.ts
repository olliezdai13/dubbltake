/**
 * Adapts a WebRTC RTCDataChannel to @dubbltake/shared's ByteChannel, for
 * FileTransfer. Uses the channel directly rather than PeerJS's send/data,
 * so frames go out as-is (no PeerJS serialization or chunking) and
 * backpressure can read the channel's real bufferedAmount.
 *
 * The channel should come from a PeerJS connection opened with
 * serialization "raw", so PeerJS doesn't try to decode our frames as well.
 */

import type { ByteChannel } from "@dubbltake/shared"

/** drained() resolves once the browser's send queue is down to this. */
const LOW_WATER_BYTES = 256 * 1024

/**
 * `connection` is the channel's peer connection, for the largest message
 * the other end accepts (FileTransfer keeps its frames within it).
 */
export function dataChannelByteChannel(channel: RTCDataChannel, connection?: RTCPeerConnection): ByteChannel {
  // PeerJS may leave it as "blob", which can't be read synchronously and so could reorder frames.
  channel.binaryType = "arraybuffer"
  channel.bufferedAmountLowThreshold = LOW_WATER_BYTES

  return {
    get maxMessageSize() {
      return connection?.sctp?.maxMessageSize
    },
    send: (frame) => channel.send(frame as Uint8Array<ArrayBuffer>),
    get bufferedAmount() {
      return channel.bufferedAmount
    },
    drained: () =>
      new Promise((resolve) => {
        if (channel.bufferedAmount <= LOW_WATER_BYTES || channel.readyState !== "open") return resolve()
        const done = () => {
          channel.removeEventListener("bufferedamountlow", done)
          channel.removeEventListener("close", done)
          resolve()
        }
        channel.addEventListener("bufferedamountlow", done)
        channel.addEventListener("close", done)
      }),
    onMessage: (handler) =>
      channel.addEventListener("message", (event: MessageEvent) => {
        if (event.data instanceof ArrayBuffer) handler(new Uint8Array(event.data))
      }),
    onClose: (handler) => channel.addEventListener("close", handler),
  }
}
