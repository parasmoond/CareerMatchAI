import OpeningCard from "./OpeningCard"
import { useEffect, useState } from "react"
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

export default function EmployerJobs({ token }: { token: string }) {
  const [appliedFilters, setAppliedFilters] = useState<Filters>(emptyFilters)
  const [jobs, setJobs] = useState<Opening[] | null>(null)
  const [offset, setOffset] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    async function browse() {
      try {
        const response = await fetch(`/api/jobs?live_only=true&limit=${pageSize + 1}`, { signal: controller.signal })
        if (!response.ok) throw new Error("Could not load the catalogue. Search again to retry.")
        const rows: Opening[] = await response.json()
        if (controller.signal.aborted) return
        setJobs(rows.slice(0, pageSize))
        setHasNext(rows.length > pageSize)
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load jobs.")
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void browse()
    return () => controller.abort()
  }, [])

  async function load(filters: Filters, start: number) {
    setLoading(true)
    setError("")


    try {
      const response = await fetch("/api/jobs/search", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify({ ...filters, offset: start }),
})
      if (!response.ok) {
  const body = await response.json().catch(() => null)
  throw new Error(
    typeof body?.detail === "string"
      ? body.detail
      : `Job search failed (${response.status}).`
  )
}

      const rows: Opening[] = await response.json()
      setJobs(rows.slice(0, pageSize))
      setHasNext(rows.length > pageSize)
      setOffset(start)
      setAppliedFilters(filters)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load jobs.")
    } finally {
      setLoading(false)
    }
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)

    const selectedMode = form.get("mode")
const mode: SearchMode =
  selectedMode === "keyword" || selectedMode === "semantic"
    ? selectedMode
    : "hybrid"
    void load({
      q: String(form.get("q") ?? "").trim(),
      location: String(form.get("location") ?? "").trim(),
      company: String(form.get("company") ?? "").trim(),
      employment_type: String(form.get("employment_type") ?? "").trim() ,mode,
    }, 0)
  }

  return (
    <section className="card job-directory" aria-labelledby="find-jobs-heading">
      <h2 id="find-jobs-heading">Explore openings</h2>

      <form onSubmit={search}>
        <label>
          Keywords
          <input name="q" maxLength={200} placeholder="Software" />
        </label>

        <label>
          Location
          <input name="location" maxLength={160} placeholder="City or region" />
        </label>

        <button type="submit" className={loading ? "working" : ""} disabled={loading}>
          {loading ? "Searching…" : "Search jobs"}
        </button>
        <details className="search-options"><summary>Company, employment type &amp; search mode</summary><div>
        <label>
            Company
       <input name="company" maxLength={160} placeholder="Optiver" />
          </label>

        <label>
          Employment type
          <input name="employment_type" maxLength={80} placeholder="Internship" />
        </label>

        <label>
  Search mode
  <select name="mode" defaultValue="hybrid">
    <option value="hybrid">Hybrid — keywords and meaning</option>
    <option value="semantic">Semantic — meaning</option>
    <option value="keyword">Keyword — literal matches</option>
  </select>
</label>
        </div></details>
      </form>

      {error && <p role="alert">{error}</p>}

      {loading && <div className="catalogue-loading" role="status">
        <span>Loading openings…</span>
        {!jobs && <div className="opening-placeholder" aria-hidden="true"><i /><i /><i /></div>}
      </div>}

      {!loading && !error && jobs?.length === 0 && (
        <p role="status">No openings matched. Try fewer keywords or filters.</p>
      )}

      {!loading && jobs && jobs.length > 0 && (
        <p role="status">Showing openings {offset + 1}–{offset + jobs.length}</p>
      )}

      {jobs?.map(job => (
        <OpeningCard job={job} key={job.id}>
          <p className="opening-status" data-ready={job.preparation_status === "ready"}>{preparationLabels[job.preparation_status]}</p>

          <details>
            <summary>Full job description</summary>
            <p style={{ whiteSpace: "pre-line" }}>{job.description}</p>
          </details>

        </OpeningCard>
      ))}

      {offset > 0 && (
        <button
          type="button"
          disabled={loading}
          onClick={() => load(appliedFilters, offset - pageSize)}
        >
          Previous
        </button>
      )}

      {hasNext && (
        <button
          type="button"
          disabled={loading}
          onClick={() => load(appliedFilters, offset + pageSize)}
        >
          Next
        </button>
      )}
    </section>
  )
}
