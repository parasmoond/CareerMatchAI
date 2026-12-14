const directionKey = "careermatchai.winter.direction"
const random = (min: number, max: number) => min + Math.random() * (max - min)

function pickDirection() {
  const direction = Math.random() < .5 ? -1 : 1
  try { sessionStorage.setItem(directionKey, String(direction)) } catch { /* Keep it in memory. */ }
  return direction
}

function restoreDirection() {
  try {
    const saved = sessionStorage.getItem(directionKey)
    if (saved === "1" || saved === "-1") return Number(saved)
  } catch { /* Storage may be disabled. */ }
  return pickDirection()
}

// Keep the weather clock outside the canvas. Hiding the tab or leaving Winter
// pauses the current stretch of weather instead of starting another gust.
function createWind(direction: number) {
  let from = 1, to = random(.38, .57)
  let elapsed = 0, hold = random(9, 15), transition = random(18, 26)

  return (seconds: number) => {
    elapsed += seconds
    while (elapsed >= hold + transition) {
      elapsed -= hold + transition
      from = to
      to = from < .7 ? random(.84, 1) : random(.38, .57)
      hold = random(8, 17)
      transition = random(18, 26)
    }
    if (elapsed <= hold) return direction * from
    // Ease into and out of each steady period with zero acceleration at both ends.
    const t = (elapsed - hold) / transition
    return direction * (from + (to - from) * t * t * (3 - 2 * t))
  }
}

let current: ReturnType<typeof createWind> | undefined

export function startWinterSession() {
  current = createWind(pickDirection())
}

export function advanceWind(seconds: number) {
  current ??= createWind(restoreDirection())
  return current(seconds)
}
