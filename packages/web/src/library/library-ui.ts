/**
 * What the lobby's library UI talks to: this tab's library hub, and everyone
 * else's scenes in the room, to get. Given by the room (App.tsx) or a mock, and
 * read with the hooks below, so screens don't thread it through their props.
 */

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react"
import type { RoomLibrary, RoomLibraryView, RoomScene } from "@dubbltake/shared"
import { libraryHub, type LibraryHub, type LibraryHubView } from "./library-hub"

export interface LibraryUi {
  hub: LibraryHub
  /** Everyone else's scenes in the room, and getting them. Null until the room is open. */
  room: RoomLibrary | null
  /** A thumbnail's URL by its sha256: from this library, or from whoever in the room has the scene. */
  thumbnail: (sha256: string, from: "library" | "room") => Promise<string | null>
}

/** Thumbnails as object URLs, made once each and kept for the visit (a few KB each). */
const urls = new Map<string, Promise<string | null>>()

export function thumbnailUrlFor(sha256: string, load: () => Promise<Uint8Array | undefined>): Promise<string | null> {
  let url = urls.get(sha256)
  if (!url) {
    url = load().then(
      (bytes) => (bytes ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/jpeg" })) : null),
      () => null,
    )
    // A failed one is tried again next time.
    void url.then((u) => u === null && urls.delete(sha256))
    urls.set(sha256, url)
  }
  return url
}

/** The library UI for a room: this tab's hub, with the room's scenes. */
export function roomLibraryUi(room: RoomLibrary | null): LibraryUi {
  return {
    hub: libraryHub,
    room,
    thumbnail: (sha256, from) =>
      thumbnailUrlFor(sha256, async () => {
        if (from === "room" && room) return room.thumbnail(sha256)
        return (await libraryHub.getView().library?.readFile(sha256)) ?? undefined
      }),
  }
}

const LibraryContext = createContext<LibraryUi | null>(null)
export const LibraryProvider = LibraryContext.Provider

/** The library UI, or null outside a room (nothing to show). */
export function useLibraryUi(): LibraryUi | null {
  return useContext(LibraryContext)
}

const NO_HUB: LibraryHubView = { library: null, scenes: [], fresh: new Set(), prompt: null, importJob: null, exportJob: null, cleared: 0 }
const noop = () => () => {}

export function useHubView(hub: LibraryHub | null | undefined): LibraryHubView {
  return useSyncExternalStore(hub ? (l) => hub.subscribe(l) : noop, () => (hub ? hub.getView() : NO_HUB))
}

const NO_ROOM: RoomLibraryView = { scenes: null, gets: {} }
export function useRoomView(room: RoomLibrary | null | undefined): RoomLibraryView {
  return useSyncExternalStore(room ? (l) => room.subscribe(l) : noop, () => (room ? room.getView() : NO_ROOM))
}

/** A thumbnail's URL once it's ready. */
export function useThumbnail(ui: LibraryUi | null, sha256: string | undefined, from: "library" | "room"): string | null {
  const [loaded, setLoaded] = useState<{ sha256: string; url: string | null } | null>(null)
  useEffect(() => {
    if (!ui || !sha256) return
    let current = true
    void ui.thumbnail(sha256, from).then((url) => current && setLoaded({ sha256, url }))
    return () => {
      current = false
    }
  }, [ui, sha256, from])
  return ui && sha256 && loaded?.sha256 === sha256 ? loaded.url : null
}

/**
 * Gets scenes from the room, first asking about any that are other
 * versions of scenes already here. `from` names who they're from, for the
 * question.
 */
export async function getScenes(ui: LibraryUi, scenes: readonly RoomScene[], from: string): Promise<void> {
  const { get, replace } = await ui.hub.planGet(scenes, from)
  ui.room?.get(get, replace)
}

/** The library's thumbnail loader outside a room (the landing page's Your scenes). */
export function libraryThumbnail(hub: LibraryHub): (sha256: string) => Promise<string | null> {
  return (sha256) => thumbnailUrlFor(sha256, async () => (await hub.getView().library?.readFile(sha256)) ?? undefined)
}
