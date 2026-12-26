import Icon from "./Icon"
import ActionSheet from "./ActionSheet"
import OpeningCard from "./OpeningCard"
import { jobLocationHeaders } from "./session"
import { useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"

type Opening = {
  id: string
  title: string
  company: string
  location: string
  employment_type: string
  description: string
  apply_url: string | null
  preparation_status: "awaiting" | "incomplete" | "ready"
  priority_location?: string
}

const preparationLabels: Record<Opening["preparation_status"], string> = {
  awaiting: "Awaiting preparation",
  incomplete: "Requirements incomplete",
  ready: "Ready for matching",
}

type SearchMode = "keyword" | "semantic" | "hybrid"

type Filters = {
  q: string
  location: string
  company: string
  employment_type: string
  mode: SearchMode
}

const emptyFilters: Filters = {
  q: "",
  location: "",
  company: "",
  employment_type: "",
  mode: "hybrid",
}

const pageSize = 10
const layouts = { split: "Split view", list: "List view", grid: "Grid view" }
type Layout = keyof typeof layouts
const wideScreen = "(min-width: 1140px)"

function matchingStatus(job: Opening) {
  return <span className="opening-status" data-ready={job.preparation_status === "ready"}>
    {preparationLabels[job.preparation_status]}
  </span>
}

type Props = {
  token: string
  revision: number
  disabled: boolean
  saved: { id: string }[] | null
  onSave: (id: string, saved: boolean) => void
}

export default function EmployerJobs({ token, revision, disabled, saved, onSave }: Props) {
  const [filtersOpen, setFiltersOpen] = useState<"inline" | "sheet" | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [layout, setLayout] = useState<Layout>(() => {
    try {
      const stored = localStorage.getItem("careermatchai.layout")
      if (stored === "grid" || stored === "list") return stored
    } catch { /* Storage may be unavailable. */ }
    return "split"
  })
  const [wide, setWide] = useState(() => matchMedia(wideScreen).matches)
  const [selectedId, setSelectedId] = useState<string>()
  const view = !wide && layout === "split" ? "list" : layout
  useEffect(() => {
    const query = matchMedia(wideScreen)
    const resize = () => setWide(query.matches)
    query.addEventListener("change", resize)
    return () => query.removeEventListener("change", resize)
  }, [])
  const [appliedFilters, setAppliedFilters] = useState<Filters>(emptyFilters)
  const [request, setRequest] = useState({ filters: emptyFilters, start: 0, revision })
  const [jobs, setJobs] = useState<Opening[] | null>(null)
  const selected = jobs?.find(job => job.id === selectedId) ?? jobs?.[0]
  const [offset, setOffset] = useState(0)
  const more = useRef<HTMLButtonElement>(null)
  const [hasNext, setHasNext] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const appending = request.revision === revision && request.start > 0
  const searching = loading && !appending

  useEffect(() => {
    const controller = new AbortController()
    const { filters } = request
    const start = request.revision === revision ? request.start : 0
    async function browse() {
      setLoading(true)
      setError("")
      try {
        const response = await fetch("/api/jobs/search", {
          method: "POST",
          signal: controller.signal,
          headers: {
            ...jobLocationHeaders("/jobs/search"),
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ ...filters, offset: start }),
        })
        if (!response.ok) {
          const body = await response.json().catch(() => null)
          throw new Error(typeof body?.detail === "string" ? body.detail : `Job search failed (${response.status}).`)
        }
        const rows: Opening[] = await response.json()
        if (controller.signal.aborted) return
        if (!start) setSelectedId(undefined)
        setJobs(previous => {
          const merged = new Map((start ? previous : [])?.map(job => [job.id, job]))
          for (const job of rows.slice(0, pageSize)) merged.set(job.id, job)
          return [...merged.values()]
        })
        setHasNext(rows.length > pageSize)
        setOffset(start)
        setAppliedFilters(filters)
      } catch (err) {
        if (!controller.signal.aborted) {
          if (!start) {
            setJobs(null)
            setHasNext(false)
            setOffset(0)
          }
          setError(err instanceof Error ? err.message : "Could not load jobs.")
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void browse()
    return () => controller.abort()
  }, [token, request, revision])

  // Prefetch one more page for plain browsing, then wait for an explicit
  // request. Never spend an extra semantic search on a scroll event.
  useEffect(() => {
    const button = more.current
    if (!button || offset || !hasNext || loading || error ||
        (appliedFilters.q && appliedFilters.mode !== "keyword")) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setRequest({ filters: appliedFilters, start: pageSize, revision })
    }, {rootMargin: "0px 0px 320px"})
    observer.observe(button)
    return () => observer.disconnect()
  }, [appliedFilters, offset, hasNext, loading, error, revision])

  function load(filters: Filters, start: number) {
    setRequest({ filters, start, revision })
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (filtersOpen === "sheet") setFiltersOpen(null)
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()

    const selectedMode = form.get("mode")
    const mode = selectedMode === "keyword" || selectedMode === "semantic" ? selectedMode : "hybrid"
    void load({
      q: String(form.get("q") ?? "").trim(),
      location: String(form.get("location") ?? "").trim(),
      company: String(form.get("company") ?? "").trim(),
      employment_type: String(form.get("employment_type") ?? "").trim(), mode,
    }, 0)
  }

  const advanced = (["company","employment_type","mode"] as const)
    .filter(key => appliedFilters[key] !== emptyFilters[key])
  const extra = advanced.length
  const filtered = Boolean(extra || appliedFilters.q || appliedFilters.location)
  function clear() {
    formRef.current?.reset()
    setFiltersOpen(null)
    load(emptyFilters, 0)
  }

  const { company, employment_type, mode } = request.filters
  const fields = <>
    <label>Company<input name="company" maxLength={160} placeholder="Company name" defaultValue={company} /></label>
    <label>Employment type<input name="employment_type" maxLength={80} placeholder="e.g. Internship" defaultValue={employment_type} /></label>
    <label>Search mode
      <select key={mode} name="mode" defaultValue={mode}>
        <option value="hybrid">Hybrid</option><option value="semantic">Semantic</option>
        <option value="keyword">Keyword</option>
      </select>
    </label>
  </>
  const reset = <button type="button" className="secondary" onClick={clear}>Clear all</button>

  return (
    <section className="card job-directory catalogue" aria-labelledby="find-jobs-heading">
      <form onSubmit={search} ref={formRef} className="job-query" role="search">
        <label className="query-field">
          <Icon name="search" size={21} /><span className="auth-sr">Keywords</span>
          <input name="q" type="search" enterKeyHint="search" maxLength={200} placeholder="Job title or skill" />
        </label>
        <label className="query-field">
          <Icon name="pin" size={20}/><span className="auth-sr">Location</span>
          <input name="location" type="search" enterKeyHint="search" maxLength={160} placeholder="City or country" />
        </label>
        <button type="button" className="filter-toggle" aria-expanded={!!filtersOpen} aria-controls="more-filters"
          onClick={() => setFiltersOpen(filtersOpen ? null : matchMedia("(max-width: 660px)").matches ? "sheet" : "inline")}>
          <Icon name="sliders"/> Filters{extra > 0 && <b>{extra}</b>}
        </button>
        <button type="submit" className={searching ? "working" : ""} disabled={searching} aria-label="Search jobs">
          {searching ? "Searching…" : <span>Search<span className="search-suffix"> jobs</span></span>}
        </button>
        {filtersOpen === "sheet" ?
          <ActionSheet id="more-filters" title="Job filters" close={() => setFiltersOpen(null)}
            actions={<>{reset}<button type="submit" disabled={searching}>Apply filters</button></>}>
            {fields}
          </ActionSheet> :
          <div id="more-filters" hidden={!filtersOpen}>{fields}{reset}</div>}
      </form>
      {!searching && !error && extra > 0 && (
        <div className="active-filters" role="group" aria-label="Applied filters">
          {advanced.map(key => {
            const value = appliedFilters[key]
            const name = { company: "Company", employment_type: "Type", mode: "Mode" }[key]
            return <button key={key} type="button" aria-label={`Remove ${name} filter, ${value}`}
              onClick={() => {
                const input = formRef.current?.elements.namedItem(key)
                if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement) input.value = emptyFilters[key]
                load({ ...appliedFilters, [key]: emptyFilters[key] }, 0)
              }}>
              <span>{name} · <b>{value}</b></span><Icon name="close" size={15}/>
            </button>
          })}
        </div>
      )}
      <div className="result-bar">
        <h2 id="find-jobs-heading">{filtered ? "Search results" : "All jobs"}</h2>
        {filtered && <button type="button" className="clear-query" onClick={clear}>Clear search <Icon name="close" size={15}/></button>}
        <div className="results-info" role="status">
          {!searching && !!jobs?.length && <>
            {jobs[0].priority_location && <span><Icon name="pin" size={15}/>{jobs[0].priority_location} first</span>}
            <span>{jobs.length} shown</span>
          </>}
        </div>
        <div className="layout-choice" role="group" aria-label="Job layout">
          {(Object.keys(layouts) as Layout[]).filter(type => wide || type !== "split").map(type =>
            <button key={type} type="button" aria-pressed={view === type} aria-label={layouts[type]} title={layouts[type]}
              onClick={() => {
                setLayout(type)
                try { localStorage.setItem("careermatchai.layout", type) } catch { /* Keep this view in memory. */ }
              }}><Icon name={type} /></button>)}
        </div>
      </div>
      {error && !appending && <p role="alert">{error}</p>}
      {searching && <div className="catalogue-loading" role="status">
        <span className="auth-sr">Loading openings…</span>
        {[1, 2, 3].map(i => <div key={i} className="opening-placeholder" aria-hidden="true"><i /><i /><i /></div>)}
      </div>}
      {!loading && !error && jobs?.length === 0 && (
        <div className="empty-library" role="status">
          <Icon name="search" size={28}/><h3>No openings found</h3>
          <p>Try a broader job title or remove a filter.</p>
          <button onClick={clear}>See all openings</button>
        </div>
      )}
      {!searching && selected && <div className={view === "split" ? "job-split" : undefined}>
        <div className="result-cards" data-layout={view}>
          {jobs?.map(job => {
            const pinned = saved?.some(row => row.id === job.id) ?? false
            return <OpeningCard job={job} key={job.id} saved={pinned} disabled={disabled}
              onSave={() => onSave(job.id, pinned)}
              pick={view === "split" ? () => setSelectedId(job.id) : undefined}
              selected={selected.id === job.id} status={matchingStatus(job)} />
          })}
        </div>
        {view === "split" && <aside id="opening-preview" className="opening-preview" tabIndex={-1} aria-label="Selected opening">
          <span className="auth-sr" role="status">{selected.title} at {selected.company}</span>
          <OpeningCard key={selected.id} job={selected} preview status={matchingStatus(selected)} />
        </aside>}
      </div>}
      {!searching && !!jobs?.length && <nav className="results-pages" aria-label="Job results">
        {error && <p role="alert">{error}</p>}
        {hasNext ? <button type="button" ref={more} className="secondary" disabled={loading}
          onClick={() => load(appliedFilters, offset + pageSize)}>
          {loading ? "Loading more…" : error ? "Try again" : "Load more jobs"}
          <Icon name="right" /></button> : <span role="status">End of results</span>}
      </nav>}
    </section>
  )
}
