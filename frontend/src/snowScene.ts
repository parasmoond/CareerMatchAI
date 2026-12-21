import { createBlizzard } from "./blizzard.ts"

const random = (min: number, max: number) => min + Math.random() * (max - min)
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max))

type Ball = {
  x: number, y: number, vx: number, vy: number, radius: number,
  startY: number, angle: number, contact: number, age: number
}
type Fragment = {
  x: number, y: number, vx: number, vy: number, radius: number,
  kickX: number, kickY: number,
  angle: number, spin: number, powder: boolean, life: number
}

// Cache the grain and uneven silhouette so the texture rotates with the snow.
function packedSnow() {
  const sprite = document.createElement("canvas")
  sprite.width = sprite.height = 112
  const pen = sprite.getContext("2d")!
  const shade = pen.createRadialGradient(36, 30, 4, 54, 52, 55)
  shade.addColorStop(0, "#fff")
  shade.addColorStop(.52, "#f1faff")
  shade.addColorStop(.85, "#c6deee")
  shade.addColorStop(1, "#8dafc8")
  pen.beginPath()
  for (let i = 0; i < 72; i++) {
    const a = i * Math.PI / 36
    const r = random(47, 50)
    pen.lineTo(56 + r * Math.cos(a), 56 + r * Math.sin(a))
  }
  pen.closePath()
  pen.fillStyle = shade
  pen.shadowColor = "#35668766"
  pen.shadowBlur = 5
  pen.fill()
  pen.shadowBlur = 0
  pen.clip()
  for (let i = 0; i < 1200; i++) {
    pen.fillStyle = i % 3 ? "#ffffff79" : "#6492b32e"
    pen.beginPath()
    pen.arc(random(5, 107), random(5, 107), random(.4, 1.9), 0, Math.PI * 2)
    pen.fill()
  }
  return sprite
}

export function createSnowScene(canvas: HTMLCanvasElement, advanceBanks: (dt: number, wind: number) => void) {
  const ctx = canvas.getContext("2d")!
  const sprite = packedSnow()
  const storm = createBlizzard(ctx)
  let width = 0, height = 0, gravity = 0
  const balls: Ball[] = []
  const pieces: Fragment[] = []
  let previous = performance.now(), frame = 0

  function resize(shelfHeight: number) {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    storm.resize(width, height, shelfHeight)
    gravity = clamp(height * .46, 280, 630)
    const ratio = Math.min(devicePixelRatio, 1.5)
    const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio)
    if (canvas.width === pixelWidth && canvas.height === pixelHeight) return
    canvas.width = pixelWidth
    canvas.height = pixelHeight
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    // Resizing clears the canvas. Repaint before the browser presents this frame.
    storm.draw(0)
    for (const ball of balls) drawBall(ball, radiusAt(ball))
  }

  function release(x: number, y: number, sweep: number, inward: number, amount: number,
                   scoop: (size: number) => number) {
    const before = balls.length
    for (let i = 0; i < amount && balls.length < 28; i++) {
      const radius = scoop(random(17, 24))
      if (!radius) break
      const startY = clamp(y + random(0, 8), radius, height - radius)
      balls.push({
        x: clamp(x + random(-6, 6), radius, width - radius), y: startY, startY, radius,
        vx: sweep + inward * random(16, 85) + random(-30, 30), vy: random(12, 58),
        angle: random(-.4, .4), contact: 0, age: 0
      })
      for (let n = 0; n < 7 && pieces.length < 728; n++) {
        pieces.push({
          x: x + random(-radius, radius), y: y + random(-4, 4),
          vx: sweep * .6 + random(-65, 65), vy: random(-48, 70),
          kickX: 0, kickY: 0, radius: radius * random(.04, .13), angle: 0, spin: 0, powder: true, life: random(.22, .58)
        })
      }
    }
    return balls.length > before
  }

  function breakApart(ball: Ball, r: number) {
    const speed = Math.hypot(ball.vx, ball.vy)
    const kick = clamp(speed * .36, 58, 350)
    // The larger, damp clumps retain momentum. Powder is lofted and catches the wind.
    for (let i = 0; i < 26 && pieces.length < 728; i++) {
      const powder = i >= 8
      const radius = r * (powder ? random(.035, .13) : random(.16, .39))
      const side = i % 2 ? 1 : -1
      pieces.push({
        x: ball.x + side * random(0, r), y: height - radius - random(1, r),
        vx: ball.vx * .62 + side * kick * random(.18, 1.1),
        vy: -kick * (powder ? random(.45, 1.35) : random(.17, .8)),
        kickX: 0, kickY: 0, radius, angle: random(0, 6.28), spin: side * random(3, 14), powder,
        life: powder ? random(.32, .98) : random(.85, 1.6)
      })
    }
  }

  function drawBall(ball: Ball, r: number) {
    const pressure = Math.min(1, ball.contact / .085)
    const gap = Math.max(0, height - ball.y - r)
    if (gap < 80) {
      ctx.fillStyle = `rgba(36,74,101,${.24 * (1 - gap / 80)})`
      ctx.beginPath()
      ctx.ellipse(ball.x, height, r * 1.35, r * .23, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.save()
    ctx.translate(ball.x, ball.y + r * pressure * .28)
    ctx.scale(r * (1 + pressure * .24), r * (1 - pressure * .28))
    ctx.rotate(ball.angle)
    ctx.drawImage(sprite, -1.15, -1.15, 2.3, 2.3)
    if (pressure) {
      ctx.strokeStyle = `rgba(78,121,156,${pressure})`
      ctx.lineWidth = .085
      ctx.beginPath()
      ctx.moveTo(-.66, .7); ctx.lineTo(-.14, .22); ctx.lineTo(-.29, -.03)
      ctx.lineTo(.16, -.34); ctx.lineTo(.05, -.96)
      ctx.moveTo(-.14, .22); ctx.lineTo(.34, .1); ctx.lineTo(.88, .44)
      ctx.stroke()
    }
    ctx.restore()
  }

  function radiusAt(ball: Ball) {
    const floor = height - ball.radius * .86
    const progress = clamp((ball.y - ball.startY) / Math.max(1, floor - ball.startY), 0, 1)
    const packed = Math.cbrt(1 - Math.exp(-14 * ball.age))
    return ball.radius * packed * (1 - .14 * progress)
  }

  function stepBalls(dt: number) {
    for (let i = balls.length - 1; i >= 0; i--) {
      const ball = balls[i]
      ball.age += dt
      if (!ball.age) continue
      const r = radiusAt(ball)
      if (!ball.contact) {
        // Smaller balls accelerate toward the air velocity more quickly.
        const air = storm.windAt(ball.x, ball.y)
        ball.vx += (air * .65 - ball.vx) * (1 - Math.exp(-dt * 10 / r))
        ball.vy += gravity * dt
        ball.x += ball.vx * dt
        ball.y += ball.vy * dt
        ball.angle += ball.vx * dt / (r * 4)
        if (ball.x < r || ball.x > width - r) {
          ball.x = clamp(ball.x, r, width - r)
          ball.vx *= -.32
        }
      }
      if (ball.y + r >= height || ball.contact) {
        ball.y = height - r
        ball.contact += dt
        if (ball.contact >= .085) {
          breakApart(ball, r)
          balls.splice(i, 1)
          continue
        }
      }
      drawBall(ball, r)
    }
  }

  function stepDebris(dt: number) {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i]
      p.life -= dt
      if (p.life <= 0) { pieces.splice(i, 1); continue }
      const r = p.radius
      const air = storm.windAt(p.x, p.y)
      p.vx += (air - p.vx) * (1 - Math.exp(-dt * (p.powder ? 4 : .35)))
      p.vy += gravity * dt * (p.powder ? .42 : 1)
      if (p.powder) storm.wake.disturb(p, p.x, p.y, .55)
      p.x += (p.vx + p.kickX) * dt
      p.y += (p.vy + p.kickY) * dt
      p.angle += p.spin * dt
      if (p.y + r >= height) {
        p.y = height - r
        p.vy = p.vy > 40 ? -p.vy * .26 : 0
        p.vx *= .56
        p.spin *= .45
      }
      ctx.globalAlpha = Math.min(1, p.life * 3)
      if (p.powder) {
        ctx.fillStyle = "#ffffffdc"
        ctx.beginPath()
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.angle)
        ctx.fillStyle = "#f6fcff"
        ctx.strokeStyle = "#95bad6"
        ctx.lineWidth = .75
        ctx.beginPath()
        ctx.moveTo(-r, 0); ctx.lineTo(-.42*r, -r); ctx.lineTo(.78*r, -.66*r)
        ctx.lineTo(r, .26*r); ctx.lineTo(.1*r, r); ctx.lineTo(-.8*r, .54*r)
        ctx.closePath()
        ctx.fill(); ctx.stroke()
        ctx.restore()
      }
    }
    ctx.globalAlpha = 1
  }

  function tick(now: number) {
    const dt = clamp((now - previous) / 1000, 0, .05)
    previous = now
    ctx.clearRect(0, 0, width, height)
    storm.draw(dt)
    advanceBanks(dt, storm.windAt(width / 2, 0))
    stepDebris(dt)
    stepBalls(dt)
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return { resize, release, wake: storm.wake, stop() {
    cancelAnimationFrame(frame)
    canvas.width = canvas.height = 0
  } }
}
