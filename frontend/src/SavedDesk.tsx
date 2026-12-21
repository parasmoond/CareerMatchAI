import { useRef, useState } from "react"
import DeskBanner from "./DeskBanner"
import OpeningCard from "./OpeningCard"
import Icon from "./Icon"

export type SavedOpening = {
  id: string
  title: string
  company: string
  location: string
  apply_url: string | null
  active: boolean
  work_mode: string
  employment_type: string
  preparation_status: "awaiting" | "incomplete" | "ready"
  requirements: string[]
}

function JobComparison({ comparison }: { comparison: SavedOpening[] }) {
  return <div className="comparison-scroll">
    <table className="job-comparison" aria-label="Opening comparison">
      <thead><tr><th scope="col">Details</th>{comparison.map(job =>
        <th scope="col" key={job.id}>{job.title}</th>)}</tr></thead>
      <tbody>
        {([["Company", "company"], ["Location", "location"], ["Work mode", "work_mode"],
          ["Employment type", "employment_type"]] as const).map(([label, field]) =>
          <tr key={field}><th scope="row">{label}</th>{comparison.map(job =>
            <td key={job.id}>{job[field]}</td>)}</tr>)}
        <tr><th scope="row">Status</th>{comparison.map(job =>
          <td key={job.id}>{job.active ? "Open" : "Closed"}</td>)}</tr>
        <tr><th scope="row">Mandatory requirements</th>{comparison.map(job =>
          <td key={job.id}>{job.preparation_status !== "ready"
            ? (job.preparation_status === "awaiting" ? "Awaiting preparation" : "Requirements incomplete")
            : job.requirements.length ? <ul>{job.requirements.map((quote, index) =>
              <li key={index}>{quote}</li>)}</ul> : "No mandatory requirements extracted."}</td>)}</tr>
      </tbody>
    </table>
  </div>
}

type Props = {
  jobs: SavedOpening[] | null
  busy: boolean
  explore: () => void
  update: (action: "load" | "remove", id?: string) => void
}

export default function SavedDesk({ jobs, busy, explore, update }: Props) {
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<"All" | "Open" | "Closed">("All")
  const [selection, setSelection] = useState<string[]>([])
  const compare = useRef<HTMLDialogElement>(null)
  const comparison = selection.flatMap(id => jobs?.filter(job => job.id === id) ?? [])
  const open = jobs?.filter(job => job.active).length ?? 0
  const companies = new Set(jobs?.map(job => job.company.trim().toLowerCase())).size
  const query = search.trim().toLowerCase()
  const filtered = jobs?.filter(job =>
    (status === "All" || job.active === (status === "Open")) &&
    [job.title, job.location, job.company].some(field => field?.toLowerCase().includes(query)))
  function toggle(id: string) {
    const ids = comparison.map(job => job.id)
    if (ids.includes(id)) setSelection(ids.filter(key => key !== id))
    else if (ids.length < 2) {
      setSelection([...ids, id])
      if (ids.length === 1) compare.current?.showModal()
    }
  }
  function clear() {
    compare.current?.close()
    setSelection([])
  }
  return <section className="card job-directory saved-directory" aria-labelledby="saved-jobs-heading">
    <DeskBanner page="saved">
      {jobs?.length ? <>
        <span><Icon name="bookmark" size={16}/>{jobs.length} {jobs.length === 1 ? "role" : "roles"}</span>
        <span><Icon name="office" size={16}/>{companies} {companies === 1 ? "company" : "companies"}</span>
      </> : "Your shortlist in one place."}
    </DeskBanner>
    {jobs === null ? <button onClick={() => update("load")} disabled={busy}>Show saved jobs</button> :
      !jobs.length ? <div className="empty-library">
        <span className="desk-symbol"><Icon name="bookmark" size={26}/></span>
        <h2>Start your shortlist</h2>
        <p>Bookmark a role to keep it here and compare it with other openings.</p>
        <button onClick={explore}>Explore jobs <Icon name="right"/></button>
      </div> : <>
        <div className="desk-tools library-tools">
          <div className="desk-tabs" role="group" aria-label="Filter saved jobs">
            {(["All","Open","Closed"] as const).map((item,i) =>
              <button key={item} aria-pressed={status === item} onClick={() => setStatus(item)}>
                {item}<span>{[jobs.length, open, jobs.length - open][i]}</span>
              </button>)}
          </div>
          <label className="saved-search">
            <Icon name="search" size={17}/>
            <input type="search" value={search} onChange={e => setSearch(e.target.value)}
              aria-label="Search saved jobs" placeholder="Role, company or city" />
          </label>
          <button className="quiet-action icon-only" aria-label="Refresh saved jobs" title="Refresh saved jobs"
            onClick={() => update("load")} disabled={busy}><Icon name="refresh"/></button>
        </div>
        {jobs.length > 1 && <div className="compare-line" data-picking={!!comparison.length}>
          <Icon name="compare"/><span aria-live="polite">{!comparison.length ? "Select two jobs to compare them side by side." :
            comparison.length === 1 ? "1 of 2 selected. Choose one more job." : "2 of 2 selected"}</span>
          {comparison.length === 2 && <button onClick={() => compare.current?.showModal()}>Compare jobs</button>}
          {!!comparison.length && <button className="quiet-action" onClick={clear}>Clear</button>}
        </div>}
        {filtered?.length === 0 && <div className="empty-library">
          <h2>No saved jobs match these filters</h2>
          <button onClick={() => { setStatus("All"); setSearch("") }}>Clear filters</button>
        </div>}
        <div className="result-cards saved-grid">
          {filtered?.map(job => <OpeningCard job={job} key={job.id} saved disabled={busy}
            onSave={() => {
              setSelection(ids => ids.filter(id => id !== job.id))
              update("remove", job.id)
            }}>
            <div className="saved-actions">
              <span className="availability" data-open={job.active}>{job.active ? "Open" : "Closed"}</span>
              {jobs.length >= 2 && <label className="compare-choice">
                <input type="checkbox" aria-label={`Compare ${job.title} at ${job.company}`} checked={selection.includes(job.id)}
                  disabled={comparison.length >= 2 && !selection.includes(job.id)}
                  onChange={() => toggle(job.id)} />Compare
              </label>}
            </div>
          </OpeningCard>)}
        </div>
      </>}
    <dialog ref={compare} className="desk-dialog compare-dialog" aria-labelledby="comparison-title"
      onClick={e => { if (e.target === e.currentTarget) compare.current?.close() }}>
      <div className="desk-heading"><h2 id="comparison-title">Compare jobs</h2>
        <button className="quiet-action" onClick={() => compare.current?.close()}><Icon name="close"/>Close</button>
      </div>
      {comparison.length === 2 ? <JobComparison comparison={comparison} /> : <p>Selection changed.</p>}
      <div className="desk-tools"><button className="quiet-action" onClick={clear}>Clear selection</button></div>
    </dialog>
  </section>
}
