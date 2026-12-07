/**
 * PeerJS configuration shared by the host and client transports
 * (peerjs-host-transport.ts, peerjs-client-transport.ts), so room-code
 * format and ICE config aren't duplicated between them.
 */

import type { PeerOptions } from "peerjs"

// Peer IDs are a global namespace on PeerJS's shared cloud broker, so we
// prefix ours to avoid colliding with other apps' peers.
export const ROOM_PREFIX = "dubbltake-"
const ROOM_CODE_LENGTH = 5
// Excludes visually ambiguous characters (0/O, 1/I/L) since codes are read
// and typed by hand between friends.
const ROOM_CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
export const MAX_HOST_RETRIES = 5

// Each client opens two data channels to the host: game messages, and a
// separate raw byte channel for files, so a big download never delays a
// game message.
export const GAME_CHANNEL_LABEL = "game"
export const FILES_CHANNEL_LABEL = "files"

export function generateRoomCode(): string {
  let code = ""
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)]
  }
  return code
}

export function normalizeRoomCode(input: string): string {
  const trimmed = input.trim().toUpperCase()
  const prefix = ROOM_PREFIX.toUpperCase()
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed
}

// PeerJS defaults to STUN *and* a free public TURN relay. TURN would carry
// our actual data (not just connection metadata) through a third party's
// server whenever a direct P2P connection can't be made, which conflicts
// with this project's "no user content ever touches a server" rule, and a
// free TURN relay wasn't going to hold up to streamed video anyway. STUN-only means a connection fails cleanly instead of
// silently relaying through infra we don't control.
export const PEER_OPTIONS: PeerOptions = {
  config: {
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
  },
}
