import { createSnowScene } from "./snowScene.ts"
import { onSnow } from "./snowBanks.ts"
import { playSnowSound, stopSnowSound, unlockSnowSound } from "./snowSound.ts"

// Listen through the decorative overlay so buttons and touch scrolling stay usable.
export function enableSnowBrush(layer: HTMLElement) {
  const scene = createSnowScene(layer.querySelector<HTMLCanvasElement>(".snow-dust")!)
  const shelves = Array.from(layer.querySelectorAll<HTMLElement>(".snow-shelf, .snow-wall"))
  let bounds = shelves.map(shelf => shelf.getBoundingClientRect())
  scene.resize(bounds[0].height)
  const measure = new ResizeObserver(() => {
    bounds = shelves.map(shelf => shelf.getBoundingClientRect())
    scene.resize(bounds[0].height)
  })
  measure.observe(layer)
  shelves.forEach(shelf => measure.observe(shelf))

  let corner = -1
  let x = 0, y = 0
  let brushed = 0, lastBurst = 0
  let trickle: number | undefined

  function release(amount: number, sweep: number, audible = true) {
    const created = scene.release(x, y, sweep, x < layer.clientWidth / 2 ? 1 : -1, amount)
    if (created && audible) playSnowSound()
  }

  function leave() {
    corner = -1
    brushed = 0
    window.clearInterval(trickle)
    trickle = undefined
  }

  function point(event: PointerEvent) {
    if (!event.isPrimary) return
    const { clientX, clientY } = event
    const index = bounds.findIndex((rect, i) => {
      const bank = shelves[i]
      const fromEdge = bank.classList.contains("snow-wall-right") ? rect.right - clientX : clientX - rect.left
      const down = clientY - rect.top
      return bank.classList.contains("snow-wall") ? onSnow(bank, down, fromEdge, rect.height)
        : onSnow(bank, fromEdge, down, rect.width)
    })
    if (index < 0) { if (corner >= 0) leave(); return }
    const dx = clientX - x
    const distance = Math.hypot(dx, clientY - y)
    x = clientX
    y = clientY
    const now = performance.now()
    if (index !== corner) {
      leave()
      corner = index
      release(3, 0)
      lastBurst = now
      trickle = window.setInterval(() => release(1, 0, false), 550)
    } else {
      brushed += distance
      if (brushed >= 4 && now - lastBurst >= 100) {
        release(brushed > 30 ? 2 : 1, Math.max(-115, Math.min(115, dx * 3)))
        brushed = 0
        lastBurst = now
      }
    }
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
