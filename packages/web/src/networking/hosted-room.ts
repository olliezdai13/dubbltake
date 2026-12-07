/**
 * A room this browser runs over PeerJS: the shared HostRoom plus what only the
 * machine running it has, its room code and connection status. The host plays
 * through `client`, like every other player. No UI here.
 *
 * Everyone's scene libraries are listed to the room, the host's included, for
 * anyone to get scenes from.
 */

import {
  HostRoom,
  libraryPort,
  type GameClient,
  type JoinRequest,
  type RoomLibrary,
  type SceneCache,
  type SceneLibrary,
  type ScenePackage,
} from "@dubbltake/shared"
import { sceneQuality } from "../library/open-library"
import { starterPack } from "../starter/starter-pack"
import { PeerJsHostTransport, type HostStatus } from "./peerjs-host-transport"

export class HostedRoom {
  /** Null until the signaling server has given us one. */
  roomCode: string | null = null
  status: HostStatus = "connecting"
  private readonly room: HostRoom

  /** @param onChange called when the room code or status changes. */
  constructor(host: JoinRequest, sceneCache: SceneCache, library: SceneLibrary, onChange: () => void) {
    // Closing the tab closes the room, telling players first. Registered before the
    // transport's own pagehide handler (which just hangs up), so it runs first.
    window.addEventListener("pagehide", this.close)
    const transport = new PeerJsHostTransport(
      (code) => {
        this.roomCode = code
        onChange()
      },
      (status) => {
        this.status = status
        onChange()
      },
    )
    this.room = new HostRoom(transport, {
      host,
      sceneCache,
      starterSource: starterPack.source,
      library: libraryPort(library, sceneQuality),
    })
  }

  /** The host player's client. */
  get client(): GameClient {
    return this.room.client
  }

  /** The players' scenes, as the host sees them, and getting them. */
  get libraryRoom(): RoomLibrary | null {
    return this.room.library?.room ?? null
  }

  /** Adds a scene, already read and checked, to the end of the lobby's scenes. */
  addScene(pkg: ScenePackage): void {
    this.room.addScene(pkg)
  }

  /**
   * Adds a starter scene once its manifest has come from the starter
   * scenes host. Every player then downloads it from there. Rejects if the
   * manifest can't be had.
   */
  async addStarterScene(sceneHash: string): Promise<void> {
    await this.room.addStarterScene(sceneHash)
  }

  readonly close = (): void => {
    window.removeEventListener("pagehide", this.close)
    this.room.close()
  }
}
