// Work in local coordinates for all three banks. "Across" starts at the screen
// edge and increases towards the page. Only the texture uses device pixels.
const cell = 2
const packingDepth = 20 // effective thickness of loose powder after compression, in CSS pixels

export function createSnowSurface(
  ctx: CanvasRenderingContext2D, scale: number, wall: boolean, right: boolean,
  edge: Float32Array,
) {
  const { width, height } = ctx.canvas
  const depth = wall ? width : height
  const pitch = cell * scale
  const cols = Math.ceil(edge.length / pitch) + 1
  const rows = Math.ceil(depth / pitch) + 1
  const missing = new Float32Array(cols * rows)
  const relief = new Float32Array(missing.length)
  const cut = new Float32Array(cols)
  const dirty = new Uint8Array(cols)
  const pause = new Float32Array(cols)
  const lip = Float32Array.from({ length: cols }, (_, i) =>
    edge[Math.min(edge.length - 1, Math.round(i * pitch))] / scale)
  let original: ImageData | undefined, frame: ImageData | undefined
  let first = cols, last = -1, elapsed = 0, pulling = 0

  function inset(p: number) {
    const u = p / pitch, i = Math.floor(u)
    return cut[i] + (cut[i+1] - cut[i]) * (u - i)
  }

  function hit(along: number, across: number) {
    const p = Math.floor(along * scale)
    if (p < 0 || p >= edge.length || across < 0 || across >= depth / scale) return false
    return across <= edge[p] / scale - inset(p) + 1
  }

  function scoop(along: number, across: number, radius: number) {
    const center = Math.round(along / cell)
    const y = Math.min(across, Math.max(0, lip[center] - cut[center] - 2))
    const core = center * rows + Math.round(y / cell)
    if (missing[core] > .92) return 0
    const rx = radius * (wall ? 2.25 : 1.7), ry = radius * 1.4
    const left = Math.max(0, Math.floor((along - rx) / cell))
    const end = Math.min(cols - 1, Math.ceil((along + rx) / cell))
    let area = 0
    for (let i = left; i <= end; i++) {
      const dx = (i * cell - along) / rx
      const bottom = Math.min(lip[i], y + ry)
      const softness = .74 + .035 * Math.sin(i * .43) + .02 * Math.sin(i * 1.18)
      for (let j = Math.max(0, Math.floor((y - ry) / cell)); j * cell < bottom; j++) {
        const k = i * rows + j
        const dy = (j * cell - y) / ry
        // Rounded pressure footprint. A second pass can only pick up what remains.
        const pressure = 1 - dx * dx - dy * dy
        if (pressure <= 0) continue
        const amount = pressure * softness * (1 - missing[k])
        missing[k] += amount
        area += amount * cell * Math.min(cell, lip[i] - j * cell)
      }
      pause[i] = 1.25 + .22 * Math.sin(i * .28)
    }
    if (!area) return 0
    first = Math.min(first, left)
    last = Math.max(last, end)
    pulling = .34
    // Volume of harvested snow = 4/3 πr³. Narrow walls and spent patches yield less.
    return Math.cbrt(area * packingDepth * 3 / (4 * Math.PI))
  }

  function render(left: number, end: number) {
    original ??= ctx.getImageData(0, 0, width, height)
    frame ??= ctx.createImageData(width, height)
    const src = original.data, dst = frame.data
    const from = Math.max(0, Math.floor((left - 1) * pitch))
    const to = Math.min(edge.length, Math.ceil((end + 1) * pitch))
    const stride = wall ? (right ? -4 : 4) : width * 4
    for (let p = from; p < to; p++) {
      const start = 4 * (wall ? p * width + (right ? width - 1 : 0) : p)
      const loss = inset(p)
      const lipNow = edge[p] - loss * scale
      const u = p / pitch, i = Math.floor(u), mix = u - i
      const slope = (cut[i+1] - (cut[i-1] ?? cut[i])) / (2 * cell)
      for (let j = 0; j < depth; j++) {
        const out = start + j * stride
        let sample = j, shade = 0
        if (j >= lipNow) {
          dst[out+3] = 0
          continue
        }
        if (loss > 0) {
          // Pull the original crystal texture over the exposed bevel, keeping
          // the undisturbed grain anchored. Light comes from the upper left.
          const bevel = Math.max(0, 1 - (lipNow - j) / (scale * (wall ? 6 : 13)))
          sample = Math.min(Math.ceil(edge[p]) - 1, Math.round(j + loss * scale * bevel))
          const v = j / pitch, row = Math.floor(v), k = i * rows + row
          const a = relief[k] * (1 - mix) + relief[k+rows] * mix
          const b = relief[k+1] * (1 - mix) + relief[k+rows+1] * mix
          shade = (a + (b - a) * (v - row)) * 48 + (b - a) * 103 +
            bevel * (Math.min(1, loss / 5) * 19 - Math.max(-1, Math.min(1, slope)) * 24)
        }
        const source = start + sample * stride
        dst[out] = src[source] - shade
        dst[out+1] = src[source+1] - shade * .72
        dst[out+2] = src[source+2] - shade * .39
        dst[out+3] = 255 * Math.min(1, lipNow - j)
      }
    }
    if (wall) ctx.putImageData(frame, 0, 0, 0, from, width, to - from)
    else ctx.putImageData(frame, 0, 0, from, 0, to - from, height)
  }

  // Merge nearby marks into small strips. Brushing both corners should not
  // require resampling the entire bank between them at every frame.
  function repaint() {
    let start = -1, end = -1
    for (let i = first; i <= last; i++) {
      if (!dirty[i]) continue
      if (start >= 0 && i - end > 12) {
        render(start, end)
        start = -1
      }
      if (start < 0) start = i
      end = i
      dirty[i] = 0
    }
    if (start >= 0) render(start, end)
  }

  function reset() {
    if (last < first) return
    if (original) ctx.putImageData(original, 0, 0)
    first = cols
    last = -1
    elapsed = pulling = 0
    missing.fill(0)
    relief.fill(0)
    dirty.fill(0)
    cut.fill(0)
    pause.fill(0)
  }

  function advance(dt: number, wind: number) {
    if (last < first) return
    elapsed += dt
    if (elapsed < (pulling > 0 ? 1 / 60 : 1 / 24)) return
    const seconds = elapsed
    elapsed = 0
    pulling -= seconds
    const follow = 1 - Math.exp(-seconds * 14)
    const drift = Math.min(1, Math.abs(wind) / 590)
    let active = false
    for (let i = first; i <= last; i++) {
      pause[i] -= seconds
      // Powder catches on the windward slope and settles into the hollow.
      const upstream = wall ? (right ? 1 : -1) * Math.sign(wind) :
        (cut[i] - (cut[i - Math.sign(wind)] ?? cut[i])) / cell
      const rate = .078 + drift * (.04 + .029 * Math.max(-1, Math.min(1, upstream)))
      let depthLost = 0
      for (let j = 0; j * cell < lip[i]; j++) {
        const k = i * rows + j
        if (!missing[k] && !relief[k]) continue
        if (pause[i] <= 0) missing[k] = Math.max(0, missing[k] - seconds * rate)
        const next = relief[k] + (missing[k] - relief[k]) * follow
        const before = relief[k]
        relief[k] = next < .0005 && !missing[k] ? 0 : next
        if (before !== relief[k]) dirty[i] = 1
        depthLost += relief[k] * Math.min(cell, lip[i] - j * cell)
      }
      // The thin frozen base stays attached even after all loose snow is gone.
      cut[i] = depthLost * .86
      if (depthLost) active = true
    }
    if (!active) reset()
    else repaint()
  }
  return { hit, scoop, advance, reset }
}
