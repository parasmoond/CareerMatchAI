import { useEffect, useRef, useState } from "react"
import FieldGallery from "./FieldGallery"
import Icon from "./Icon"
import { jobLocationHeaders } from "./session"

type Opening = {
  id: string
  title: string
  company: string
  location: string
  work_mode: string
  employment_type: string
  apply_url: string | null
  is_sample: boolean
}

const pageSize = 4
const initial = { q: "", location: "", offset: 0 }
type Search = typeof initial

function posting(job: Opening) {
  return job.apply_url && /^https?:\/\//i.test(job.apply_url) ? job.apply_url : undefined
}

function Comparison({ jobs }: { jobs: Opening[] }) {
  const rows = [
    ["Role", "title"], ["Company", "company"], ["Location", "location"],
    ["Workplace", "work_mode"], ["Employment", "employment_type"],
  ] as const
  return <dl className="cm-comparison">
    {rows.map(([label, field]) => <div key={field}>
      <dt>{label}</dt>
      {jobs.map(job => <dd key={job.id}>{job[field]?.trim() || "Not listed"}</dd>)}
    </div>)}
    <div><dt>Original listings</dt>{jobs.map(job => <dd key={job.id}>
      {posting(job) ? <a href={posting(job)} target="_blank" rel="noopener noreferrer">
        View posting <Icon name="launch" size={15}/></a> : "Link unavailable"}
    </dd>)}</div>
  </dl>
}

export default function JobExplorer() {
  const section = useRef<HTMLElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const touch = useRef<{x:number; y:number} | null>(null)
  const [request, setRequest] = useState<Search | null>(null)
  const [result, setResult] = useState<{request: Search; jobs: Opening[] | null} | null>(null)
  const [selected, setSelected] = useState<Opening[]>([])
  const [comparing, setComparing] = useState(false)

  // Keep database work off the initial page load. A search can also start the first request.
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setRequest(previous => previous ?? initial)
        observer.disconnect()
      }
    }, { rootMargin: "360px" })
    observer.observe(section.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const params = new URLSearchParams({
      live_only: "true", q: request.q, location: request.location,
      limit: String(pageSize + 1), offset: String(request.offset),
    })
    const timer = window.setTimeout(() => controller.abort(), 12000)
    let active = true
    fetch("/api/jobs?" + params, { signal: controller.signal, headers: jobLocationHeaders("/jobs") })
      .then(response => {
        if (!response.ok) throw new Error("Catalogue unavailable")
        return response.json() as Promise<Opening[]>
      })
      .then(rows => {
        if (active) setResult({request, jobs: rows.filter(row => !row.is_sample)})
      })
      .catch(() => { if (active) setResult({request, jobs: null}) })
      .finally(() => window.clearTimeout(timer))
    return () => { active = false; window.clearTimeout(timer); controller.abort() }
  }, [request])

  const loading = !result || result.request !== request
  const jobs = result?.jobs
  const search = request ?? initial
  const page = search.offset / pageSize + 1
  const hasFilters = Boolean(search.q || search.location)
  const showComparisonTools = loading || !!jobs?.length || selected.length > 0
  function showResults() {
    if (window.matchMedia("(max-width:900px)").matches) {
      board.current?.scrollIntoView({block: "start"})
    }
  }
  function browse(next: Search) {
    setComparing(false)
    setRequest(next)
    showResults()
  }
  function reset() {
    form.current?.reset()
    browse({ ...initial })
  }

  function turnPage(direction: number) {
    if (loading || comparing || !jobs || (direction > 0 ? jobs.length <= pageSize : !search.offset)) return
    browse({ ...search, offset: search.offset + direction * pageSize })
  }

  function chooseField(q: string) {
    const input = form.current!.elements.namedItem("q") as HTMLInputElement
    form.current!.reset()
    input.value = q
    setComparing(false)
    setRequest({ ...initial, q })
    section.current?.scrollIntoView({ block: "start" })
    if (matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true })
  }
  return <>
    <FieldGallery choose={chooseField} />
    <section className="cm-discover" id="jobs" ref={section}>
    <span className="cm-wave" aria-hidden="true" />
    <div className="cm-section cm-reveal">
      <div className="cm-discover-copy">
        <span className="cm-label"><Icon name="search" /> Find jobs</span>
        <h2>Compare <em>openings.</em></h2>
        <p>Search by role, company or location. Pick two jobs to compare them side by side.</p>
        <form ref={form} role="search" aria-label="Browse jobs" onSubmit={e => {
          e.preventDefault()
          const values = new FormData(e.currentTarget)
          if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
          browse({ q: String(values.get("q")).trim(), location: String(values.get("location")).trim(), offset: 0 })
        }}>
          <label><Icon name="search"/><input type="search" enterKeyHint="search" name="q" maxLength={200} placeholder="Job title or company" aria-label="Job title or company" /></label>
          <label><Icon name="pin"/><input type="search" enterKeyHint="search" name="location" maxLength={160} placeholder="City or country" aria-label="City or country" /></label>
          <div><button className="cm-btn">Search jobs <Icon name="right"/></button>
            {hasFilters && <button type="button" className="cm-plain" onClick={reset}>Clear filters</button>}
          </div>
        </form>
      </div>
      <div className="cm-board" ref={board} aria-label="Job results" role="region" aria-busy={loading}
        data-empty={!showComparisonTools}
        onTouchStart={e => {
          const point = e.touches[0]
          touch.current = e.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null
        }}
        onTouchCancel={() => { touch.current = null }}
        onTouchEnd={e => {
          if (!touch.current) return
          const dx = e.changedTouches[0].clientX - touch.current.x
          const dy = e.changedTouches[0].clientY - touch.current.y
          touch.current = null
          if (Math.abs(dx) > Math.max(65, Math.abs(dy) * 2)) turnPage(dx < 0 ? 1 : -1)
        }}>
        <div className="cm-board-head">
          <strong aria-live="polite">{comparing ? "Compare roles" : "Open positions"}
            {!comparing && !loading && !!jobs?.length && <small>Page {page}</small>}
          </strong>
          {!comparing && (loading || search.offset > 0 || (jobs && jobs.length > pageSize)) && <div>
            <button disabled={loading || !search.offset} aria-label="Previous jobs"
              onClick={() => turnPage(-1)}><Icon name="left"/></button>
            <button disabled={loading || !jobs || jobs.length <= pageSize} aria-label="Next jobs"
              onClick={() => turnPage(1)}><Icon name="right"/></button>
          </div>}
        </div>
        {comparing ? <Comparison jobs={selected}/> : loading ? (
          <div className="cm-loading-jobs" role="status" aria-label="Finding openings">
            {Array.from({length:pageSize}, (_, index) => <div aria-hidden="true" key={index}><i/><i/></div>)}
          </div>
        ) : !jobs ? (
          <div className="cm-wait" role="status">
            <Icon name="work" size={26}/>
            <strong>Job listings are unavailable</strong>
            <p>Try again in a moment or explore how résumé matching works below.</p>
            <button onClick={() => browse({...search})}>Try again <Icon name="right" size={16}/></button>
          </div>
        ) : !jobs.length ? (
          <div className="cm-wait" role="status">
            <Icon name="search" size={26}/>
            <strong>{hasFilters ? "No matching jobs" : "No openings on this page"}</strong>
            <p>{hasFilters ? "Try another title or a wider location." : "Check back later for new listings."}</p>
            {(hasFilters || search.offset > 0) && <button onClick={reset}>Browse all jobs <Icon name="right" size={16}/></button>}
          </div>
        ) : <ul aria-label={"Openings, page " + page}>{jobs.slice(0,pageSize).map(job => {
          const chosen = selected.some(item => item.id === job.id)
          return <li key={job.id}>
            <label title="Add to comparison">
              <input type="checkbox" checked={chosen} disabled={!chosen && selected.length === 2}
                aria-label={"Compare " + job.title + " at " + job.company}
                onChange={() => setSelected(chosen ? selected.filter(item => item.id !== job.id) : [...selected,job])} />
            </label>
            <div>
              {posting(job) ? <a href={posting(job)} target="_blank" rel="noopener noreferrer">
                {job.title} <Icon name="launch" size={16}/></a> : <strong>{job.title}</strong>}
              <small>{[job.company,job.location].filter(Boolean).join(" · ")}</small>
            </div>
          </li>
        })}</ul>}
        {showComparisonTools && <div className="cm-board-foot">
          {selected.length ? <button onClick={() => { setComparing(false); setSelected([]) }}>Clear selection</button>
            : <span>Select two roles</span>}
          <button disabled={selected.length < 2 || loading} onClick={() => {setComparing(!comparing); showResults()}}>
            {comparing ? "Back to results" : "Compare (" + selected.length + "/2)"} <Icon name="right" size={16}/>
          </button>
        </div>}
      </div>
    </div>
  </section>
  </>
}
