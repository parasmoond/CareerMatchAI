import { useLayoutEffect, useRef } from "react"

export const travelTime = 2400
export const summit: [number,number] = [1377,39]

type Stop = { week: number; fraction: number }

// One fixed-size landscape. Pan from the cabin to the summit in photo coordinates.
const spanX = 1.95
const spanY = 2.55
const clamp = (n: number) => Math.min(1, Math.max(0, n))

function cameraAt(path: SVGPathElement, distance: number) {
  const point = path.getPointAtLength(distance)
  const across = clamp((point.x - 238) / (summit[0] - 238))
  const up = clamp((857 - point.y) / (857 - summit[1]))
  // Leave sky above the summit for the full flagpole.
  const top = 12 * up - 100 * (1 - 1/spanY) * (1-up)
  return `translate3d(${-100 * (1 - 1/spanX) * across}%,${top}%,0)`
}

export function useTrailCamera(stops: Stop[], preview?: boolean) {
  const stage = useRef<HTMLDivElement>(null)
  const previous = useRef(stops)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = stops
    const node = stage.current
    if (!node || preview || !stops.length) return
    node.style.width = spanX * 100 + "%"
    node.style.height = spanY * 100 + "%"
    const lines = node.querySelectorAll<SVGPathElement>(".trail-filled")
    const lights = node.querySelectorAll<SVGPathElement>(".trail-light")
    const current = stops.findIndex(s => s.fraction < 1)
    const target = current < 0 ? stops.length - 1 : current
    const path = lines[target]
    node.style.transform = cameraAt(path, path.getTotalLength() * stops[target].fraction)
    const motion = matchMedia("(prefers-reduced-motion: reduce)")
    if (motion.matches || before[0]?.week !== stops[0]?.week) return
    const index = stops.findIndex((stop, i) => stop.fraction !== before[i]?.fraction)
    if (index < 0 || !before[index] || index > target) return

    const from = before[index].fraction
    const to = stops[index].fraction
    const line = lines[index]
    const length = line.getTotalLength()
    const frames = Array.from({length: 81}, (_, i) => ({
      transform: cameraAt(line, length * (from + (to - from) * i / 80))
    }))
    const options = { duration: travelTime, easing: "cubic-bezier(.38,0,.28,1)" }
    const animations = [
      node.animate(frames, options),
      line.animate([from, to].map(value => ({
        strokeDasharray: value * 100 + " 101", opacity: 1
      })), options),
      lights[index].animate([from, to].map(value => ({
        strokeDashoffset: String(-value * 100), opacity: 1
      })), options),
    ]
    if (to === 1 && lights[index + 1]) {
      animations.push(lights[index + 1].animate([{opacity: 0}, {opacity: 0}], options))
      for (const el of node.querySelectorAll('[data-reveal="' + (target + 1) + '"]')) {
        animations.push(el.animate([{opacity:0}, {opacity:1}],
          {duration:750, delay:travelTime-550, fill:"backwards"}))
      }
    }
    function cancel() {
      for (const animation of animations) animation.cancel()
      motion.removeEventListener("change", cancel)
    }
    motion.addEventListener("change", cancel)
    return cancel
  }, [stops, preview])
  return stage
}
