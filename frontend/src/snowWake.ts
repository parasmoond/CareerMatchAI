// The weather sets the long-running drift. A cursor only disturbs the air
// locally, so a flake can briefly travel upwind without reversing the storm.
type Grain = { kickX: number, kickY: number }
type Stroke = {
  x: number, y: number, dx: number, dy: number, length2: number,
  radius: number, strength: number, age: number
}

export function createSnowWake() {
  const trail: Stroke[] = []
  let present = false, x = 0, y = 0, last = 0
  let wind = 0, damping = 1

  function move(px: number, py: number, time: number) {
    const dx = px - x, dy = py - y, ms = time - last
    const length2 = dx * dx + dy * dy
    if (present && ms >= 0 && length2 > 0) {
      const distance = Math.sqrt(length2)
      const speed = Math.min(1, distance / Math.max(8, Math.min(ms, 50)) / 1.6)
      // Use swept segments so a fast flick also catches flakes between events.
      // Weight by distance, not event count, for high polling rate mice.
      if (trail.length === 24) trail.shift()
      trail.push({
        x, y, dx, dy, length2, radius: 66 + speed * 54,
        strength: Math.min(1, distance / 66) * (.24 + speed * .76), age: 0
      })
    }
    present = true
    x = px
    y = py
    last = time
  }

  function leave() { present = false }

  function advance(dt: number, air: number) {
    wind = air
    damping = Math.exp(-5.2 * dt)
    const fade = Math.exp(-dt * 10)
    for (const s of trail) {
      s.age += dt
      s.x += air * dt * .38
      s.strength *= fade
    }
    while (trail.length && trail[0].age >= .38) trail.shift()
  }

  function disturb(f: Grain, px: number, py: number, response: number) {
    if (!present && !trail.length && !f.kickX && !f.kickY) return
    let ax = 0, ay = 0
    if (present) {
      const dx = px - x, dy = py - y
      const r2 = dx * dx + dy * dy
      if (r2 < 84 * 84) {
        // Split the flow above and below the pointer. A small sideways bias
        // steers even head-on flakes around it instead of trapping them.
        const push = (1 - r2 / (84 * 84)) ** 2 * (3000 + Math.abs(wind) * 6)
        const side = dy >= 0 ? 1 : -1
        const radial = push / Math.sqrt(r2 + 36)
        ax += dx * radial * .58
        ay += dy * radial + side * push * .38
      }
    }
    for (const s of trail) {
      const ux = px - s.x, uy = py - s.y
      const t = Math.min(1, Math.max(0, (ux * s.dx + uy * s.dy) / s.length2))
      const dx = ux - t * s.dx, dy = uy - t * s.dy
      const r2 = dx * dx + dy * dy, limit = s.radius * s.radius
      if (r2 >= limit) continue
      const push = s.strength * (1 - r2 / limit) ** 2 * 4900
      const radial = push / Math.sqrt(r2 + 80)
      // Entrained powder follows the stroke, with a pair of rolling eddies
      // peeling off on opposite sides as the wake is carried downwind.
      const along = push * (.44 - 1.35 * r2 / limit) / Math.sqrt(s.length2)
      ax += dx * radial + s.dx * along
      ay += dy * radial + s.dy * along
    }
    const impulse = response * (1 - damping) / 5.2
    const vx = f.kickX * damping + ax * impulse
    const vy = f.kickY * damping + ay * impulse
    const speed2 = vx * vx + vy * vy
    const cap = speed2 > 780 ** 2 ? 780 / Math.sqrt(speed2) : 1
    f.kickX = Math.abs(vx) < .1 ? 0 : vx * cap
    f.kickY = Math.abs(vy) < .1 ? 0 : vy * cap
  }

  return { move, leave, advance, disturb }
}
