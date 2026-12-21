import { createSnowSurface } from "./snowSurface.ts"

// Original relief, separate from the moving storm. A fixed seed keeps the same
// ridges and crystals when a panel opens or a scrollbar changes the viewport.
function generator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const dice = generator(817)
const noise = Float32Array.from({ length: 65536 }, () => dice() - .5)
function texture(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y)
  const u = x - i, v = y - j
  const a = i & 255, b = (i + 1) & 255
  const r = (j & 255) * 256, s = ((j + 1) & 255) * 256
  const t = u*u*(3-2*u), k = v*v*(3-2*v)
  return (noise[r+a] * (1-t) + noise[r+b] * t) * (1-k) +
    (noise[s+a] * (1-t) + noise[s+b] * t) * k
}

// A cross-section through overlapping drifts. The soft union rounds the
// valleys between clumps and keeps the entire shelf a single solid surface.
function drifts(span: number, scale: number, size: number, rng: () => number) {
  const heights = new Float32Array(span)
  for (let x = -size; x < span / scale + size;) {
    const radius = size * (.5 + rng() * .92)
    const height = radius * (.16 + rng() * .29)
    const from = Math.max(0, Math.floor((x - radius) * scale))
    const end = Math.min(span, Math.ceil((x + radius) * scale))
    const blend = radius * .09
    for (let i = from; i < end; i++) {
      const u = (i / scale - x) / radius
      const mound = height * Math.max(0, 1 - u * u) ** 1.28
      const joint = Math.max(0, blend - Math.abs(heights[i] - mound))
      heights[i] = Math.max(heights[i], mound) + joint * joint / (4 * blend)
    }
    x += radius * (.78 + rng() * .97)
  }
  return heights
}

function paint(canvas: HTMLCanvasElement, wall: boolean, right: boolean) {
  const scale = Math.min(2, window.devicePixelRatio)
  const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale)
  if (!w || !h) return
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")!
  const pixels = ctx.createImageData(w, h)
  const span = wall ? h : w, depth = wall ? w : h
  const rng = generator(right ? 911 : wall ? 22 : 870)
  const seed = right ? 57 : wall ? 23 : 9
  const edge = new Float32Array(span)
  const size = Math.min(wall ? 13 : 36, depth / scale * .36)
  const rolls = drifts(span, scale, size, rng)
  const clumps = drifts(span, scale, size * .32, rng)
  const previous = new Float32Array(depth)
  for (let i = 0; i < span; i++) {
    const x = i / scale, end = Math.abs(2 * i / span - 1)
    const broad = texture(x / 86, seed), lumps = texture(x / 21, seed + 1)
    const outline = wall ? .57 + .33 * end ** 3 + broad * .31 + lumps * .22
      : .65 + .15 * end ** 3 + broad * .13 + lumps * .07
    const bulge = rolls[i] + clumps[i]
    // Compress deeper drifts near the corners before the canvas clips them flat.
    const extent = outline + scale / depth * (bulge + texture(x / 6, seed) * 2 +
      texture(x / 1.8, seed) * 1.4 + rng() * .78)
    const lip = edge[i] = depth * (extent < .84 ? extent : .84 + .15 * Math.tanh((extent - .84) / .15))
    const tilt = i ? (bulge - rolls[i-1] - clumps[i-1]) * scale : 0
    let last = 0
    for (let j = 0; j < lip; j++) {
      const y = j / scale, t = j / lip
      const drift = texture(x / 63, y / 23 + seed)
      const mound = texture(x / 17, y / 12 + drift + seed)
      const relief = drift * 10 + mound * 3.5 + texture(x / 5, y / 4) * .87 +
        texture(x / 1.9, y / 2.2) * .36
      const slope = ((i && j < edge[i-1] ? relief - previous[j] : 0) * .55 + (j ? relief - last : 0)) * scale
      previous[j] = last = relief
      const rim = Math.min(1, Math.max(0, t + .12 * mound + .06 * drift))
      const grain = (rng() - .5) * (8 + 11 * t)
      const ridge = Math.max(0, 1 - Math.abs(rim - .69) * 5)
      // A rolled lip catches the light on its crest, with blue shade underneath.
      // Coarse and fine grains soften the border where loose powder gathers.
      const distance = (lip - j) / scale
      const face = Math.max(0, 1 - distance / (size * .31 + bulge))
      const crest = Math.max(0, 1 - Math.abs(face - .29) * 3.3)
      const powder = face ? texture(x / 3.7, y / 2.5 + seed) * 29 + grain * 1.15 : 0
      const rolled = face * (54 * face - tilt * 27 + powder) - crest * (17 + bulge)
      const shade = 15 + 60 * rim ** 5 - ridge * 10 - slope * 26 - drift * 31 - mound * 12 + grain + rolled
      const px = wall ? (right ? w - 1 - j : j) : i
      const k = ((wall ? i : j) * w + px) * 4
      pixels.data[k] = 258 - shade
      pixels.data[k+1] = 260 - shade * .77
      pixels.data[k+2] = 264 - shade * .51
      pixels.data[k+3] = 255 * Math.min(1, lip - j)
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return createSnowSurface(ctx, scale, wall, right, edge)
}

export type SnowBanks = ReturnType<typeof mountSnowBanks>

export function mountSnowBanks(layer: HTMLElement) {
  const banks = Array.from(layer.querySelectorAll<HTMLCanvasElement>(".snow-bank"))
  const surfaces = new Map<Element, ReturnType<typeof createSnowSurface>>()
  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) {
      const surface = paint(target as HTMLCanvasElement, target.classList.contains("snow-wall"), target.classList.contains("snow-wall-right"))
      if (surface) surfaces.set(target, surface)
    }
  })
  banks.forEach(bank => observer.observe(bank))
  return {
    banks,
    surface: (bank: Element) => surfaces.get(bank),
    advance(dt: number, wind: number) {
      for (const surface of surfaces.values()) surface.advance(dt, wind)
    },
    reset() {
      for (const surface of surfaces.values()) surface.reset()
    },
    stop() { observer.disconnect() }
  }
}
