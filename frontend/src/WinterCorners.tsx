import { useEffect, useRef } from "react"
import { enableSnowBrush } from "./snowBrush"
import { mountSnowBanks } from "./snowBanks"

export default function WinterCorners() {
  const corners = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const layer = corners.current
    if (!layer) return
    const unmount = mountSnowBanks(layer)
    const motion = matchMedia("(prefers-reduced-motion: reduce)")
    let stop: (() => void) | undefined
    function sync() {
      const enabled = document.documentElement.dataset.theme === "winter" && !motion.matches && !document.hidden
      if (enabled && !stop && layer) stop = enableSnowBrush(layer)
      if (!enabled && stop) { stop(); stop = undefined }
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
    motion.addEventListener("change", sync)
    document.addEventListener("visibilitychange", sync)
    sync()
    return () => {
      unmount()
      observer.disconnect()
      motion.removeEventListener("change", sync)
      document.removeEventListener("visibilitychange", sync)
      stop?.()
    }
  }, [])
  return <div ref={corners} className="winter-corners" aria-hidden="true">
    <canvas className="snow-bank snow-shelf" />
    <canvas className="snow-bank snow-wall snow-wall-left" />
    <canvas className="snow-bank snow-wall snow-wall-right" />
    <canvas className="snow-dust" />
  </div>
}
