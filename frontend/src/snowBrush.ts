import { createSnowScene } from "./snowScene.ts"
import type { SnowBanks } from "./snowBanks.ts"
import { playSnowSound, stopSnowSound, unlockSnowSound } from "./snowSound.ts"

// Listen through the decorative overlay so buttons and touch scrolling stay usable.
export function enableSnowBrush(layer: HTMLElement, snow: SnowBanks) {
  const scene = createSnowScene(layer.querySelector<HTMLCanvasElement>(".snow-dust")!, snow.advance)
  const shelves = snow.banks
  let bounds = shelves.map(shelf => shelf.getBoundingClientRect())
  scene.resize(bounds[0].height)
  const measure = new ResizeObserver(() => {
    bounds = shelves.map(shelf => shelf.getBoundingClientRect())
    scene.resize(bounds[0].height)
  })
  measure.observe(layer)
  shelves.forEach(shelf => measure.observe(shelf))

  let lastBank = -1
  let lastX = 0, lastY = 0, lastBurst = 0
  function leave() {
    lastBank = -1
    scene.wake.leave()
  }

  function point(event: PointerEvent) {
    if (!event.isPrimary) return
    const { clientX: x, clientY: y } = event
    scene.wake.move(x, y, event.timeStamp)
    for (let i = 0; i < bounds.length; i++) {
      const rect = bounds[i]
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
      const bank = shelves[i]
      const surface = snow.surface(bank)
      if (!surface) continue
      const wall = bank.classList.contains("snow-wall")
      const right = bank.classList.contains("snow-wall-right")
      const localX = right ? rect.right - x : x - rect.left
      const localY = y - rect.top
      const along = wall ? localY : localX, across = wall ? localX : localY
      if (!surface.hit(along, across)) continue

      const now = performance.now()
      const entry = lastBank !== i
      const dx = x - lastX, dy = y - lastY
      const distance = Math.hypot(dx, dy)
      if (!entry && (distance < 5 || (distance < 23 && now - lastBurst < 95))) return
      const sweep = entry ? 0 : Math.max(-115, Math.min(115, dx * 3))
      const inward = wall ? (right ? -1 : 1) : (x < bounds[0].width / 2 ? 1 : -1)
      // Sample a fast sweep between pointer events. A stationary pointer leaves
      // the hollow alone, so it can collect fresh snow even before the mouse exits.
      const steps = entry ? 1 : Math.min(6, Math.ceil(distance / 27))
      let audible = false
      for (let step = steps - 1; step >= 0; step--) {
        const offset = step / steps
        const a = along - (wall ? dy : dx) * offset
        const b = across - (wall ? (right ? -dx : dx) : dy) * offset
        if (!surface.hit(a, b)) continue
        const created = scene.release(x - dx * offset, y - dy * offset, sweep, inward, entry ? 2 : 1,
          size => surface.scoop(a, b, size))
        if (created) audible = true
      }
      if (audible) playSnowSound()
      lastBank = i
      lastX = x
      lastY = y
      lastBurst = now
      return
    }
    lastBank = -1
  }
  function onUp(event: PointerEvent) { if (event.pointerType !== "mouse") leave() }
  function onOut(event: PointerEvent) { if (!event.relatedTarget) leave() }
  const controller = new AbortController()
  const options = { passive: true, capture: true, signal: controller.signal }
  window.addEventListener("pointerdown", unlockSnowSound, options)
  window.addEventListener("keydown", unlockSnowSound, options)
  window.addEventListener("pointerup", unlockSnowSound, options)
  window.addEventListener("pointermove", point, options)
  window.addEventListener("pointerdown", point, options)
  window.addEventListener("pointerout", onOut, options)
  window.addEventListener("pointercancel", leave, options)
  window.addEventListener("pointerup", onUp, options)
  window.addEventListener("blur", leave, { signal: controller.signal })
  return () => {
    controller.abort()
    measure.disconnect()
    leave()
    scene.stop()
    stopSnowSound()
  }
}
