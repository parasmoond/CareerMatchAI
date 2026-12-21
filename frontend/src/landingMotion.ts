// Measure the stationary markers on layout changes. The sticky cards themselves
// move, so using their rectangles as scroll anchors would cause feedback.
export function mountFolds(page: HTMLElement) {
  const get = (selector: string) => page.querySelector<HTMLElement>(selector)!
  const header = get(".cm-header")
  const cover = get(".cm-cover")
  const hero = get(".cm-hero")
  const deck = get(".cm-deck")
  const sheets = Array.from(deck.querySelectorAll<HTMLElement>(".cm-sheet"))
  const markers = Array.from(deck.querySelectorAll<HTMLElement>(".cm-waypoint"))
  const timeline = typeof ScrollTimeline !== "undefined" && "rangeStart" in Animation.prototype
    ? new ScrollTimeline({ source: document.scrollingElement! }) : null
  const effects: Animation[] = []
  const fallback: Array<(scroll: number) => void> = []
  let frame = 0
  let scrolling = false
  let idleTimer = 0

  // Native timelines keep the folds in sync with the browser's own scrolling.
  // Older browsers scrub the same keyframes, with no scroll-time layout reads.
  function animate(element: Element, from: number, to: number, frames: PropertyIndexedKeyframes) {
    const options: KeyframeAnimationOptions = { fill: "both", easing: "ease-in-out" }
    if (timeline) {
      options.timeline = timeline
      options.rangeStart = from + "px"
      options.rangeEnd = to + "px"
    } else {
      options.duration = 1000
    }
    const animation = element.animate(frames, options)
    effects.push(animation)
    if (!timeline) {
      animation.pause()
      let previous = -1
      fallback.push(scroll => {
        const time = Math.max(0, Math.min(1, (scroll - from) / (to - from))) * 1000
        if (time !== previous) animation.currentTime = time
        previous = time
      })
    }
  }

  function scrub() {
    frame = 0
    const scroll = window.scrollY
    for (const update of fallback) update(scroll)
  }

  function resumeDecorations() {
    scrolling = false
    page.classList.remove("cm-scrolling")
  }

  function onScroll() {
    if (!scrolling) {
      scrolling = true
      page.classList.add("cm-scrolling")
    }
    // A mouse wheel can report a separate scrollend for every notch.
    window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(resumeDecorations, 160)
    if (!timeline && !frame) frame = requestAnimationFrame(scrub)
  }

  function clear() {
    for (const effect of effects) effect.cancel()
    effects.length = 0
    fallback.length = 0
  }

  let lastLayout = ""
  function measure() {
    const height = window.innerHeight
    const bar = header.offsetHeight
    const heroHeight = hero.offsetHeight
    const sizes = sheets.map(sheet => sheet.offsetHeight)
    const scroll = window.scrollY
    const starts = markers.map(marker => marker.getBoundingClientRect().top + scroll)
    const layout = [height, bar, heroHeight, ...sizes, ...starts].join()
    if (layout === lastLayout) return
    lastLayout = layout
    clear()

    const heroTop = Math.min(bar, height - heroHeight)
    const spacing = Math.min(24, Math.round(height * .025))
    const room = height - bar - Math.max(...sizes) - spacing * (sheets.length - 1)
    const stack = room >= 12
    const pin = bar + (stack ? Math.min(84, Math.round(room * .4)) : 0)
    cover.style.setProperty("--pin-hero", heroTop + "px")
    deck.classList.toggle("cm-stack", stack)
    deck.style.setProperty("--pin", pin + "px")
    deck.style.setProperty("--offset", (pin - bar) + "px")
    deck.style.setProperty("--gap", spacing + "px")

    const start = bar - heroTop
    const end = start + heroHeight
    animate(hero, start, end, { transform: [
      "perspective(155vh) rotateX(0deg) scale(1)",
      "perspective(155vh) rotateX(-50deg) scale(.86)",
    ] })
    animate(get(".cm-hero .cm-shade"), start, end, { opacity: [0, 1] })
    animate(get(".cm-copy"), start, end, { transform: ["translateY(0)", "translateY(-65px)"] })
    animate(get(".cm-hero .cm-view"), start, end, { transform: ["scale(1)", "scale(1.12)"] })
    animate(get(".cm-wave"), start, start + heroHeight * .42, { transform: ["scaleY(0)", "scaleY(1)"] })

    sheets.forEach((sheet, i) => {
      const top = pin + i * spacing
      const enter = starts[i] - height
      const flat = enter + (height - (stack ? top : height * .32)) * .58
      animate(sheet.querySelector(".cm-panel")!, enter, flat, { transform: [
        "perspective(1550px) rotateX(-32deg) scale(.95)",
        "perspective(1550px) rotateX(0deg) scale(1)",
      ] })
      animate(sheet.querySelector(".cm-paper")!, enter, flat, { transform: [
        "translateY(48px) perspective(900px) rotateY(24deg) rotateZ(6deg)",
        "translateY(0) perspective(900px) rotateY(0deg) rotateZ(0deg)",
      ] })
      if (!stack || i === sheets.length - 1) return
      const overlap = starts[i + 1] - top - sizes[i]
      const covered = starts[i + 1] - top - spacing
      const depth = sheets.length - i - 1
      animate(sheet, overlap, covered, { transform: [
        "perspective(1550px) rotateX(0deg) scale(1)",
        "perspective(1550px) rotateX(-8deg) scale(" + (1 - .044 * depth) + ")",
      ] })
      animate(sheet.querySelector(".cm-shade")!, overlap, covered, { opacity: [0, .5] })
    })
    if (!timeline) scrub()
  }

  const visible = new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.classList.toggle("cm-in-view", entry.isIntersecting)
  }, { threshold: .12 })
  const scenes = [hero, ...sheets, get(".cm-night")]
  for (const scene of scenes) visible.observe(scene)
  const resize = new ResizeObserver(measure)
  for (const element of [page, header, hero, deck, ...sheets]) resize.observe(element)
  document.addEventListener("scroll", onScroll, { passive: true })
  window.addEventListener("resize", measure)
  measure()
  return () => {
    resize.disconnect()
    visible.disconnect()
    document.removeEventListener("scroll", onScroll)
    window.clearTimeout(idleTimer)
    resumeDecorations()
    window.removeEventListener("resize", measure)
    cancelAnimationFrame(frame)
    clear()
    deck.classList.remove("cm-stack")
    for (const scene of scenes) scene.classList.remove("cm-in-view")
  }
}
