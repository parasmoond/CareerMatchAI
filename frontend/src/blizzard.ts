import { advanceWind } from "./winterWind.ts"
import { createSnowWake } from "./snowWake.ts"

const random = (min: number, max: number) => min + Math.random() * (max - min)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => t * t * (3 - 2 * t)
const wrap = (n: number, size: number) => n - Math.floor(n / size) * size

// Interpolate a repeating grid of noise. The two horizontal edges join when
// the wind carries the texture off screen in either direction.
function noiseGrid() {
  const values = Float32Array.from({ length: 256 * 256 }, () => Math.random())
  return (x: number, y: number, period: number) => {
    const ix = Math.floor(x), iy = Math.floor(y)
    const u = smooth(x - ix), v = smooth(y - iy)
    const a = ix & (period - 1), b = (ix + 1) & (period - 1)
    const row = (iy & 255) * 256, next = ((iy + 1) & 255) * 256
    return mix(mix(values[row+a], values[row+b], u), mix(values[next+a], values[next+b], u), v)
  }
}

// Bake the powder once. Warping the fine grains around the larger billows
// gives the passing veils a ragged, wind-sheared edge.
function powderTexture() {
  const canvas = document.createElement("canvas")
  const w = canvas.width = 512, h = canvas.height = 192
  const ctx = canvas.getContext("2d")!
  const pixels = ctx.createImageData(w, h)
  const noise = noiseGrid()
  for (let y = 0; y < h; y++) {
    const v = y / h
    const taper = Math.sin(Math.PI * v) ** 2
    for (let x = 0; x < w; x++) {
      const u = x / w
      const warped = v + .23 * noise(u * 4, v * 3, 4) + .038 * noise(u * 16, v * 13, 16)
      let density = 0
      for (let n = 4, amplitude = .46; n <= 128; n *= 2, amplitude *= .6) {
        density += amplitude * noise(u * n, warped * n * 1.6, n)
      }
      const light = smooth(Math.max(0, Math.min(1, (density - .39) * 3.3)))
      const offset = (y * w + x) * 4
      pixels.data[offset] = 157 + 95 * light
      pixels.data[offset + 1] = 190 + 65 * light
      pixels.data[offset + 2] = 215 + 40 * light
      pixels.data[offset + 3] = taper * Math.max(0, density - .26) * 365
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}

function snowSprite(soft: boolean) {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 48
  const ctx = canvas.getContext("2d")!
  const ice = ctx.createRadialGradient(23, 22, 0, 24, 24, 24)
  ice.addColorStop(0, "#fff")
  ice.addColorStop(soft ? .22 : .46, soft ? "#ffffffe0" : "#fffffffa")
  ice.addColorStop(.64, soft ? "#f3fbff60" : "#e7f6ffed")
  ice.addColorStop(.78, soft ? "#accde729" : "#88adc852")
  ice.addColorStop(1, "#97bdda00")
  ctx.fillStyle = ice
  ctx.fillRect(0, 0, 48, 48)
  return canvas
}

let powder: HTMLCanvasElement | undefined

export function createBlizzard(ctx: CanvasRenderingContext2D) {
  const wake = createSnowWake()
  const mist = powder ??= powderTexture()
  const clouds = ctx.createPattern(mist, "repeat-x")!
  const soft = snowSprite(true), sharp = snowSprite(false)
  let width = 1, height = 1, top = 0
  let time = 0, travel = 0, velocity = 0

  function particle(kind: "dust" | "flake" | "near" | "ground") {
    const depth = kind === "dust" ? random(.35, .78) : kind === "near" ? random(1.25, 1.6) : random(.8, 1.14)
    const size = kind === "dust" ? random(1.4, 4) : kind === "ground" ? random(2, 5)
      : kind === "near" ? random(15, 25) : random(6, 12)
    return {
      kind, depth, size, image: kind === "flake" ? sharp : soft,
      x: Math.random(), y: Math.random(), phase: random(0, Math.PI * 2),
      fall: random(76, 155) * depth, vx: velocity * depth, vy: 0,
      kickX: 0, kickY: 0, liftY: 0,
      response: kind === "dust" ? 1.15 : kind === "near" ? .78 : 1.04 - size * .017,
      opacity: kind === "flake" ? random(.67, .95) : random(.28, .65)
    }
  }
  const snow: ReturnType<typeof particle>[] = []

  function resize(w: number, h: number, shelfHeight: number) {
    width = w
    height = h
    top = shelfHeight * .68
    const count = Math.round(Math.max(25, Math.min(68, 22 + w * h / 52000)))
    if (count * 8 === snow.length) return
    snow.length = 0
    for (let i = 0; i < count; i++) {
      for (let n = 0; n < 5; n++) snow.push(particle("dust"))
      snow.push(particle("ground"), particle("flake"), particle(i % 6 === 0 ? "near" : "dust"))
    }
  }

  // Small local differences keep neighboring flakes together without making
  // the entire storm pulse or reverse during a steady stretch.
  function windAt(x: number, y: number) {
    return velocity * (1 + .035 * Math.sin(y * .008 + time * .22)
      + .025 * Math.sin((x - travel) * .0016 + y * .006))
  }

  function veil(center: number, thickness: number, speed: number, opacity: number) {
    const span = Math.max(width, 740) * 1.24
    const x = wrap(travel * speed + speed * span, span)
    const y = height * center - thickness / 2 + Math.sin(time * speed * .34) * thickness * .08
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.translate(x, y)
    ctx.scale(span / mist.width, thickness / mist.height)
    ctx.fillStyle = clouds
    ctx.fillRect(-x * mist.width / span, 0, width * mist.width / span, mist.height)
    ctx.restore()
  }

  function draw(dt: number) {
    time += dt
    const wind = advanceWind(dt)
    const strength = Math.abs(wind)
    velocity = wind * Math.min(590, 140 + width * .34)
    travel += velocity * dt
    wake.advance(dt, velocity)

    // Broad distant squalls, a faster crossing front and low drifting snow.
    veil(.31, height * .93, .39, .09 + .24 * strength)
    veil(.63 + .14 * Math.sin(time * .16), height * .51, .84, .26 * strength)
    veil(.98, height * .45, 1.12, .15 + .44 * strength)
    veil(1 - .035 * strength, height * (.11 + .11 * strength), 1.36, .42 * strength)

    const depth = Math.max(1, height - top)
    const relax = 1 - Math.exp(-dt * 5)
    for (const f of snow) {
      const ground = f.kind === "ground"
      const x = f.x * width
      // Loose snow skims the ground, lifts in a rolling plume, then settles.
      // Heavier grains stay low while finer powder rides higher in strong wind.
      const arc = ground ? Math.sin(Math.PI * f.y) : 0
      const loft = ground ? Math.min(150, depth * .17) * strength * (1.18 - f.size * .16) : 0
      const y = ground ? height - loft * arc + f.liftY : top + depth * f.y
      const eddy = Math.sin((x - travel) * .005 + y * .012 + time * .47)
      const flutter = Math.sin(time * 1.65 + f.phase)
      const lift = strength * (eddy * 84 + flutter * 38)
      const flow = windAt(x, y) * f.depth * (1 + flutter * .035)
      // On login the existing canvas may still be carrying the previous wind.
      f.vx = f.vx * flow <= 0 ? flow : mix(f.vx, flow, relax)
      const arcRate = (.19 + .15 * strength) * f.depth
      f.vy = ground ? -loft * Math.PI * arcRate * Math.cos(Math.PI * f.y) : mix(f.vy, f.fall + lift, relax)
      wake.disturb(f, x, y, f.response)
      const vx = f.vx + f.kickX, vy = f.vy + f.kickY
      f.x += vx * dt / width
      if (f.x < -.05 || f.x > 1.05) {
        f.x = wrap(f.x + .05, 1.1) - .05
        f.kickX = f.kickY = f.liftY = 0
      }
      if (ground) {
        f.liftY = Math.min(0, f.liftY + f.kickY * dt) * Math.exp(-3 * dt)
        f.y = wrap(f.y + dt * arcRate, 1)
      } else {
        f.y = Math.max(-.06, f.y + vy * dt / depth)
        if (f.y > 1.03) {
          f.y = 0
          f.x = Math.random()
          f.kickX = f.kickY = 0
        }
      }

      const fade = ground ? arc * strength : Math.min(1, Math.max(0, f.y * 22))
      const density = f.kind === "dust" ? .38 + .62 * strength : 1
      ctx.globalAlpha = f.opacity * fade * density * (.85 + flutter * .15)
      // Stretch along the local velocity like a camera shutter, keeping the
      // closer flakes rounder and the windblown powder fine and diffuse.
      const blur = Math.min(22, Math.hypot(vx, vy) * (f.kind === "flake" ? .009 : .024))
      const length = f.size + blur
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(Math.atan2(vy, vx))
      ctx.drawImage(f.image, -length / 2, -f.size / 2, length, f.size)
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  return { resize, draw, windAt, wake }
}
