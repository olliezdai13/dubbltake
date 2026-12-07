import { useState } from "react"
import { LobbyIcon } from "./lobby-icons"

/**
 * A scene's thumbnail, 16:9 and cropped to fill. Without one (a scene from
 * before thumbnails, one still on its way, or one that won't load) it's plain
 * grey with a warning icon, or, where a missing picture is no problem (the
 * Scene Browser), a film frame.
 */
export function SceneThumb({ src, className, missing = "warning" }: { src: string | null | undefined; className?: string; missing?: "warning" | "film" }) {
  const [failed, setFailed] = useState<string | null>(null)
  const ok = src && failed !== src
  return (
    <span className={["lb-thumb", ok ? "" : "is-missing", className].filter(Boolean).join(" ")} aria-hidden="true">
      {ok ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} /> : <LobbyIcon name={missing} size={20} />}
    </span>
  )
}
