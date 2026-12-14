// Static relief, separate from the moving storm. A fixed seed keeps the same
// ridges and crystals when a panel opens or a scrollbar changes the viewport.
function generator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const dice = generator(817)
const noise = Float32Array.from({ length: 65536 }, () => dice() - .5)
const boundaries = new WeakMap<Element, Float32Array>()

export function onSnow(bank: Element, along: number, across: number, length: number) {
  const edge = boundaries.get(bank)
  if (!edge || along < 0 || along >= length || across < 0) return false
  const scale = edge.length / length
  return across <= edge[Math.floor(along * scale)] / scale + 3
}
function texture(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y)
  const u = x - i, v = y - j
  const a = i & 255, b = (i + 1) & 255
  const r = (j & 255) * 256, s = ((j + 1) & 255) * 256
  const t = u*u*(3-2*u), k = v*v*(3-2*v)
  return (noise[r+a] * (1-t) + noise[r+b] * t) * (1-k) +
    (noise[s+a] * (1-t) + noise[s+b] * t) * k
}

function icicle(ctx: CanvasRenderingContext2D, x: number, y: number, length: number, rng: () => number) {
  const w = Math.min(6.5, length * (.08 + rng() * .1))
  const lean = (rng() - .5) * w * .8
  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  ctx.moveTo(-w, 0)
  ctx.quadraticCurveTo(-w * .55, length * .22, lean - .56, length)
  ctx.quadraticCurveTo(lean, length + 1, lean + .56, length)
  ctx.quadraticCurveTo(w * .63, length * .26, w, 0)
  ctx.closePath()
  ctx.clip()
  const glass = ctx.createLinearGradient(-w, 0, w, 0)
  for (const [offset, color] of [[0,"#658ba9bb"],[.24,"#e1f9ff"],[.41,"#ffffff"],
    [.53,"#aed4edb8"],[.72,"#5482a29c"],[1,"#f3ffff"]] as const) glass.addColorStop(offset, color)
  ctx.fillStyle = glass
  ctx.fillRect(-w, 0, w * 2, length + 1)
  ctx.globalCompositeOperation = "source-atop"
  for (let v = 5; v < length; v += 1 + rng() * 3) {
    ctx.fillStyle = rng() > .35 ? "#ffffff87" : "#44749d66"
    ctx.fillRect(-w, v, w * 2, rng() + .3)
  }
  ctx.fillStyle = "#f8ffff"
  ctx.fillRect(lean - .6, length - 2, 1.2, 3)
  ctx.restore()
}

function paint(canvas: HTMLCanvasElement, wall: boolean, right: boolean) {
  const scale = Math.min(2, window.devicePixelRatio)
  const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale)
  if (!w || !h || (w === canvas.width && h === canvas.height && canvas.dataset.painted)) return
  canvas.width = w
  canvas.height = h
  canvas.dataset.painted = "true"
  const ctx = canvas.getContext("2d")!
  const pixels = ctx.createImageData(w, h)
  const span = wall ? h : w, depth = wall ? w : h
  const rng = generator(right ? 911 : wall ? 22 : 870)
  const seed = right ? 57 : wall ? 23 : 9
  const edge = new Float32Array(span)
  const previous = new Float32Array(depth)
  for (let i = 0; i < span; i++) {
    const x = i / scale, end = Math.abs(2 * i / span - 1)
    const broad = texture(x / 86, seed), lumps = texture(x / 21, seed + 1)
    const outline = wall ? .57 + .33 * end ** 3 + broad * .31 + lumps * .22
      : .65 + .15 * end ** 3 + broad * .13 + lumps * .07
    const lip = edge[i] = Math.min(depth - 1, outline * depth +
      scale * (texture(x / 6, seed) * 3 + texture(x / 1.8, seed) * 2 + rng()))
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
      const shade = 15 + 89 * rim ** 5 - ridge * 10 - slope * 26 - drift * 31 - mound * 12 + grain
      const px = wall ? (right ? w - 1 - j : j) : i
      const k = ((wall ? i : j) * w + px) * 4
      pixels.data[k] = 258 - shade
      pixels.data[k+1] = 260 - shade * .77
      pixels.data[k+2] = 264 - shade * .51
      pixels.data[k+3] = 255 * Math.min(1, lip - j)
    }
  }
  ctx.putImageData(pixels, 0, 0)
  const boundary = edge.slice()
  boundaries.set(canvas, boundary)
  if (!wall) {
    ctx.scale(scale, scale)
    ctx.globalCompositeOperation = "destination-over"
    for (let x = 5; x < span / scale; x += 45 + rng() * 115) {
      const cluster = 3 + Math.floor(rng() * 7)
      for (let i = 0; i < cluster && x * scale < span; i++, x += 3 + rng() * 7) {
        const y = edge[Math.floor(x * scale)] / scale - 5
        const length = (depth / scale - y - 2) * (.25 + .75 * rng() ** 2)
        icicle(ctx, x, y, length, rng)
        for (let p = Math.floor((x - 3) * scale); p < Math.min(span, (x + 3) * scale); p++) {
          boundary[p] = Math.max(boundary[p], (y + length) * scale)
        }
      }
    }
  }
}

export function mountSnowBanks(layer: HTMLElement) {
  const banks = layer.querySelectorAll<HTMLCanvasElement>(".snow-bank")
  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) {
      paint(target as HTMLCanvasElement, target.classList.contains("snow-wall"), target.classList.contains("snow-wall-right"))
    }
  })
  banks.forEach(bank => observer.observe(bank))
  return () => observer.disconnect()
}
