import Icon from "./Icon"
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

type Props = {
  token: string
  revision: number
  disabled: boolean
  saved: { id: string }[] | null
  onSave: (id: string, saved: boolean) => void
}

export default function EmployerJobs({ token, revision, disabled, saved, onSave }: Props) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const [layout, setLayout] = useState(() => {
    try { return localStorage.getItem("careermatchai.layout") === "grid" ? "grid" : "list" } catch { return "list" }
  })
  const [appliedFilters, setAppliedFilters] = useState<Filters>(emptyFilters)
  const [request, setRequest] = useState({ filters: emptyFilters, start: 0, revision })
  const [jobs, setJobs] = useState<Opening[] | null>(null)
  const [offset, setOffset] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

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
        setJobs(rows.slice(0, pageSize))
        setHasNext(rows.length > pageSize)
        setOffset(start)
        setAppliedFilters(filters)
      } catch (err) {
        if (!controller.signal.aborted) {
          setJobs(null)
          setHasNext(false)
          setOffset(0)
          setError(err instanceof Error ? err.message : "Could not load jobs.")
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void browse()
    return () => controller.abort()
  }, [token, request, revision])

  function load(filters: Filters, start: number) {
    setRequest({ filters, start, revision })
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)

    const selectedMode = form.get("mode")
    const mode = selectedMode === "keyword" || selectedMode === "semantic" ? selectedMode : "hybrid"
    void load({
      q: String(form.get("q") ?? "").trim(),
      location: String(form.get("location") ?? "").trim(),
      company: String(form.get("company") ?? "").trim(),
      employment_type: String(form.get("employment_type") ?? "").trim(), mode,
    }, 0)
  }

  const extra = [appliedFilters.company, appliedFilters.employment_type, appliedFilters.mode !== "hybrid"].filter(Boolean).length
  const filtered = Boolean(extra || appliedFilters.q || appliedFilters.location)
  function clear() {
    formRef.current?.reset()
    setFiltersOpen(false)
    load(emptyFilters, 0)
  }
  function changePage(direction: number) {
    load(appliedFilters, offset + pageSize * direction)
    formRef.current?.scrollIntoView({block:"start"})
  }

  return (
    <section className="card job-directory catalogue" aria-labelledby="find-jobs-heading">
      <form onSubmit={search} ref={formRef} className="job-query" role="search">
        <label className="query-field">
          <Icon name="search" size={21} /><span className="auth-sr">Keywords</span>
          <input name="q" type="search" maxLength={200} placeholder="Title, skill or company" />
        </label>
        <label className="query-field">
          <Icon name="pin" size={20}/><span className="auth-sr">Location</span>
          <input name="location" type="search" maxLength={160} placeholder="City or country" />
        </label>
        <button type="button" className="filter-toggle" aria-expanded={filtersOpen} aria-controls="more-filters"
          onClick={() => setFiltersOpen(!filtersOpen)}><Icon name="sliders"/> Filters{extra > 0 && <b>{extra}</b>}</button>
        <button type="submit" className={loading ? "working" : ""} disabled={loading}>
          {loading ? "Searching…" : "Search jobs"}
        </button>
        <div id="more-filters" hidden={!filtersOpen}>
          <label>Company<input name="company" maxLength={160} placeholder="Company name" /></label>
          <label>Employment type<input name="employment_type" maxLength={80} placeholder="e.g. Internship" /></label>
          <label>Search mode
            <select name="mode" defaultValue="hybrid">
              <option value="hybrid">Hybrid</option><option value="semantic">Semantic</option>
              <option value="keyword">Keyword</option>
            </select>
          </label>
          <button type="button" className="secondary" onClick={clear}>Clear all</button>
        </div>
      </form>
      <div className="result-bar">
        <h2 id="find-jobs-heading">{filtered ? "Search results" : "Explore openings"}</h2>
        {filtered && <button type="button" className="clear-query" onClick={clear}>Clear search <Icon name="close" size={15}/></button>}
        <div className="results-info" role="status">
          {!loading && !!jobs?.length && <>
            {jobs[0].priority_location && <span><Icon name="pin" size={15}/>{jobs[0].priority_location} first</span>}
            <span>{offset + 1}–{offset + jobs.length}</span>
          </>}
        </div>
        <div className="layout-choice" role="group" aria-label="Job layout">
          {(["list","grid"] as const).map(type =>
            <button key={type} type="button" aria-pressed={layout === type} aria-label={type === "grid" ? "Grid view" : "List view"}
              onClick={() => {
                setLayout(type)
                try { localStorage.setItem("careermatchai.layout", type) } catch { /* Keep this view in memory. */ }
              }}><Icon name={type} /></button>)}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && <div className="catalogue-loading" role="status">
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
      {!loading && <div className="result-cards" data-layout={layout}>
        {jobs?.map(job => {
          const pinned = saved?.some(row => row.id === job.id) ?? false
          return <OpeningCard job={job} key={job.id} saved={pinned} disabled={disabled}
            onSave={() => onSave(job.id, pinned)}
            status={<span className="opening-status" data-ready={job.preparation_status === "ready"}>{preparationLabels[job.preparation_status]}</span>} />
        })}
      </div>}
      {!loading && (offset > 0 || hasNext) && <nav className="results-pages" aria-label="Job results">
        <button type="button" className="secondary" disabled={!offset} onClick={() => changePage(-1)}>
          <Icon name="left" /> Previous</button>
        <span>Page {offset / pageSize + 1}</span>
        <button type="button" className="secondary" disabled={!hasNext} onClick={() => changePage(1)}>
          Next <Icon name="right" /></button>
      </nav>}
    </section>
  )
}
