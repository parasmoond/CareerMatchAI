import { useEffect, useRef } from "react"
import Icon from "./Icon"

const jumpBehavior = () => matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"

// Track rows, not individual grid cells. Rebuild the index only when the
// collection changes size, a description opens, or the layout changes.
export default function ResultNavigator({ page }: { page: string }) {
  const dock = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = dock.current!
    const host = nav.closest("main")!
    const previous = nav.querySelector<HTMLButtonElement>("[data-prev]")!
    const next = nav.querySelector<HTMLButtonElement>("[data-next]")!
    const counter = nav.querySelector("output")!
    let rows: {card: HTMLElement; index: number; top: number}[] = []
    let count = 0, frame = 0, current = -1, end = 0, clearance = 0
    let selected = -1, topInset = 0
    function visibleSelection() {
      const top = rows[selected]?.top
      return top !== undefined && top >= scrollY + topInset && top < scrollY + innerHeight - 75
    }
    function update() {
      frame = 0
      const y = scrollY + Math.max(clearance + 12, Math.min(195, innerHeight * .27))
      const hidden = rows.length < 2 || y < rows[0].top || scrollY >= end
      if (nav.hidden !== hidden) nav.hidden = hidden
      if (nav.hidden) return
      let index = 0
      while (index + 1 < rows.length && rows[index + 1].top <= y) index++
      // Several rows may fit at the bottom. Once scrolling is clamped, use
      // the keyboard focus to distinguish them and allow going back up.
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) {
        const focused = rows.findIndex(row => row.card === document.activeElement)
        index = focused >= index ? focused : rows.length - 1
      }
      // Follow the chosen preview until the reader scrolls past its card.
      if (visibleSelection()) index = selected
      if (current === index) return
      current = index
      const first = rows[index].index + 1
      const last = rows[index + 1]?.index ?? count
      counter.textContent = (last === first ? first : first + "–" + last) + " / " + count
      nav.style.setProperty("--progress", last / count * 100 + "%")
      previous.disabled = index === 0
      next.disabled = index === rows.length - 1
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const resize = new ResizeObserver(measure)
    function measure() {
      const snow = document.querySelector<HTMLElement>(".snow-shelf")?.offsetHeight ?? 0
      topInset = snow
      clearance = Math.max(snow + 16, Math.min(95, innerHeight * .16))
      const cards = Array.from(host.querySelectorAll<HTMLElement>(".result-cards .opening-card"))
        .filter(card => card.offsetWidth)
      count = cards.length
      current = -1
      rows = []
      for (const [index, card] of cards.entries()) {
        // offsetTop ignores animated transforms. Account for the offset parent
        // in a positioned panel without measuring the moving card itself.
        const parent = card.offsetParent
        const top = card.offsetTop + (parent && parent !== document.body ? parent.getBoundingClientRect().top + scrollY : 0)
        if (!rows.length || top > rows[rows.length - 1].top + 2) rows.push({card, index, top})
        end = top + card.offsetHeight
      }
      const picked = host.querySelector('.pick-job[aria-pressed="true"]')?.closest(".opening-card")
      selected = picked ? rows.findIndex(({card}) => card === picked) : -1
      schedule()
    }
    function observeLists() {
      resize.disconnect()
      resize.observe(host)
      host.querySelectorAll(".result-cards").forEach(list => resize.observe(list))
      measure()
    }
    function jump(direction: number) {
      const row = rows[(visibleSelection() ? selected : current) + direction]
      if (!row) return
      window.scrollTo({top: row.top - clearance, behavior: jumpBehavior()})
      row.card.focus({ preventScroll: true })
      schedule()
    }
    function keyboard(event: KeyboardEvent) {
      if ((nav.hidden && !visibleSelection()) || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
          document.querySelector("dialog[open]") || (event.target as Element).closest("input,textarea,select,[contenteditable]")) return
      if (event.key === "j") jump(1)
      if (event.key === "k") jump(-1)
    }
    previous.onclick = () => jump(-1)
    next.onclick = () => jump(1)
    const changes = new MutationObserver(events => {
      if (events.some(event => !nav.contains(event.target))) observeLists()
    })
    changes.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden","data-layout"] })
    observeLists()
    window.addEventListener("scroll", schedule, {passive:true})
    window.addEventListener("resize", measure)
    window.addEventListener("keydown", keyboard)
    return () => {
      changes.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", measure)
      window.removeEventListener("keydown", keyboard)
    }
  }, [page])
  return <nav className="result-dock" aria-label="Browse openings" hidden ref={dock}>
    <button data-prev type="button" aria-keyshortcuts="k" title="Previous row (K)" aria-label="Previous row"><Icon name="left" /></button>
    <output aria-label="Visible jobs" aria-live="off" />
    <button data-next type="button" aria-keyshortcuts="j" title="Next row (J)" aria-label="Next row"><Icon name="right" /></button>
    <button type="button" title="Back to top" aria-label="Back to top" onClick={()=>{
      window.scrollTo({ top: 0, behavior: jumpBehavior() })
      document.querySelector<HTMLElement>(".workspace-nav [aria-current]")?.focus({preventScroll:true})
    }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16M12 21V9m-6 6 6-6 6 6" /></svg></button>
  </nav>
}
