import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import "./SkillGap.css"

type Opening = { id: string; title: string; company: string }
type Skill = {
  skill: string
  requirement: string
  category: "work" | "capability" | "preferred"
  priority: "high" | "medium" | "low" | null
  resume_section: string | null
  resume_evidence: string | null
  matched_term: string | null
}
type Check = { key: string; requirement: string; status: "satisfied" | "not_satisfied" | "unknown" }
type Report = {
  job_id: string
  job_title: string
  company: string
  summary: {
    total_criteria: number
    evidence_found: number
    evidence_coverage: number | null
    eligibility_failed: number
    eligibility_unknown: number
    eligibility_satisfied: number
  }
  strengths: Skill[]
  gaps: Skill[]
  eligibility: Check[]
}
type Actions = {
  token: string
  dirty: boolean
  onResume: () => void
  onExpired: () => void
  onAsk: (job: Opening) => boolean
  onBuild: (job: Opening) => void
}
type Failure = { title: string; detail: string; action: "resume" | "login" | "retry" | "close" }
type RequestState = { report: Report } | { failure: Failure } | null

const OpenReport = createContext<((job: Opening) => void) | null>(null)

function ChartIcon() {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 19h18M5 15v-4m6 4V7m6 8v-3M18 2v6m-3-3h6"/>
  </svg>
}

export function SkillGapButton({ job }: { job: Opening }) {
  const open = useContext(OpenReport)
  if (!open) return null
  return <button type="button" className="gap-trigger" aria-haspopup="dialog"
    aria-label={`Analyze skill gaps for ${job.title} at ${job.company}`} onClick={() => open(job)}>
    <ChartIcon />Analyze skill gaps
  </button>
}

export function SkillGapProvider({ children, ...actions }: Actions & { children: ReactNode }) {
  const [selected, setSelected] = useState<Opening | null>(null)
  return <OpenReport.Provider value={setSelected}>
    {children}
    {selected && <GapDialog {...actions} job={selected} close={() => setSelected(null)} />}
  </OpenReport.Provider>
}

function failure(status: number, detail: string): Failure {
  if (status === 401) return { title: "Session expired", detail: "Sign in again to see your personal report.", action: "login" }
  if (status === 404 && /r[eé]sum[eé]/i.test(detail))
    return { title: "Save your résumé first", detail, action: "resume" }
  if (status === 404) return { title: "Opening unavailable", detail: detail || "This opening may have closed.", action: "close" }
  if (status === 409) return {
    title: /incomplete/i.test(detail) ? "Requirements incomplete" : "Waiting for job requirements",
    detail: detail + " Check back after preparation finishes.", action: "retry",
  }
  return { title: "Couldn’t load this analysis", detail: detail || "Check your connection and try again.", action: "retry" }
}

function GapDialog({ job, token, dirty, onResume, onExpired, onAsk, onBuild, close }: Actions & { job: Opening; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<RequestState>(null)
  const [notice, setNotice] = useState("")
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/skill-gap`, {
          method: "POST", headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
        })
        const data = await response.json().catch(() => null)
        if (controller.signal.aborted) return
        if (!response.ok) {
          setState({ failure: failure(response.status, typeof data?.detail === "string" ? data.detail : "") })
        } else if (data?.job_id !== job.id || !data.summary || !Array.isArray(data.gaps) ||
          !Array.isArray(data.strengths) || !Array.isArray(data.eligibility)) {
          setState({ failure: failure(0, "We couldn’t verify the report for this opening.") })
        } else setState({ report: data })
      } catch {
        if (!controller.signal.aborted) setState({ failure: failure(0, "") })
      }
    }
    // StrictMode may dispose the first effect before its request starts.
    queueMicrotask(() => { if (!controller.signal.aborted) void load() })
    return () => controller.abort()
  }, [job.id, token, attempt])

  const report = state && "report" in state ? state.report : null
  const error = state && "failure" in state ? state.failure : null
  function ask() {
    if (onAsk({ id: job.id, company: job.company, title: job.title })) close()
    else setNotice("Your chat is busy or has an unsent draft. Your report is still open.")
  }

  return <dialog ref={dialog} className="gap-dialog" aria-labelledby="gap-heading"
    onCancel={close} onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="gap-layout">
      <div className="gap-top">
        <h2 id="gap-heading"><ChartIcon />Skill gap analysis</h2>
        <button type="button" className="gap-close" onClick={close} aria-label="Close analysis">
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg>
        </button>
      </div>
      <div className="gap-scroll">
        {!state && <div className="gap-loading" role="status">
          <div aria-hidden="true" />Comparing your saved résumé with {job.title}…
        </div>}
        {error && <div className="gap-error" role="alert">
          <p>{job.company} · {job.title}</p>
          <h3>{error.title}</h3><p>{error.detail}</p>
          {error.action === "retry" && <button type="button" onClick={() => { setState(null); setAttempt(n => n + 1) }}>Check again</button>}
          {error.action === "resume" && <button type="button" onClick={() => { close(); onResume() }}>Open résumé</button>}
          {error.action === "login" && <button type="button" onClick={() => { close(); onExpired() }}>Sign in</button>}
          {error.action === "close" && <button type="button" onClick={close}>Close</button>}
        </div>}
        {report && <Analysis report={report} dirty={dirty} />}
      </div>
      {report && <div className="gap-actions">
        {notice && <p role="status">{notice}</p>}
        <button type="button" className="secondary" onClick={() => { close(); onResume() }}>Review résumé</button>
        {report.gaps.length > 0 && <button type="button" onClick={() => { close(); onBuild(job) }}>Build roadmap</button>}
        <button type="button" className="gap-ask" onClick={ask}><span aria-hidden="true">✦</span> Ask for a plan</button>
      </div>}
    </div>
  </dialog>
}

const category = { capability: "Skill", work: "Work experience", preferred: "Preferred" }
const checkLabel = { satisfied: "Met", not_satisfied: "Unmet", unknown: "Needs confirmation" }
const views = { gaps: "Gaps", strengths: "Strengths", eligibility: "Eligibility" }
type View = keyof typeof views

function Analysis({ report, dirty }: { report: Report; dirty: boolean }) {
  const { summary, eligibility, gaps, strengths } = report
  const [view, setView] = useState<View>(gaps.length ? "gaps" : eligibility.length ? "eligibility" : "strengths")
  const coverage = summary.evidence_coverage
  return <>
    <div className="gap-hero">
      <div>
        <p>{report.company}</p>
        <h3>{report.job_title}</h3>
        <div>{summary.total_criteria
          ? <>Your résumé shows evidence for <b>{summary.evidence_found} of {summary.total_criteria}</b> criteria.</>
          : "No skill criteria were extracted from this posting."}</div>
      </div>
      <div className="gap-gauge">
        <svg viewBox="0 0 120 120" aria-hidden="true" fill="none">
          <circle cx="60" cy="60" r="57" stroke="#ffffff70" strokeDasharray="1 5" />
          <circle cx="60" cy="60" r="48" stroke="#ffffff29" strokeWidth="8" />
          {coverage != null && coverage > 0 && <circle className="gap-progress" cx="60" cy="60" r="48"
            pathLength="100" stroke="currentColor" strokeWidth="8" strokeLinecap="round"
            strokeDasharray={`${coverage} 100`} transform="rotate(-90 60 60)" />}
        </svg>
        <b>{coverage == null ? "—" : `${coverage}%`}</b><span>Coverage</span>
      </div>
    </div>
    {dirty && <p className="gap-warning">This report uses your last saved résumé. Save your edits to include them.</p>}
    <p className="gap-caption">Coverage counts each criterion equally. Your alignment score uses different weights.</p>
    {!!eligibility.length && <div className="gap-facts" aria-label="Mandatory requirements">
      <strong>Eligibility</strong>
      <span data-tone="met">{summary.eligibility_satisfied} met</span>
      <span data-tone={summary.eligibility_failed ? "high" : ""}>{summary.eligibility_failed} unmet</span>
      <span data-tone={summary.eligibility_unknown ? "medium" : ""}>{summary.eligibility_unknown} unconfirmed</span>
    </div>}
    <div className="gap-switch" role="group" aria-label="Report sections">
      {(Object.keys(views) as View[]).map(key =>
        <button type="button" key={key} aria-pressed={view === key} onClick={() => setView(key)}>
          {views[key]} <span>{report[key].length}</span>
        </button>)}
    </div>
    <section className="gap-section" key={view} aria-label={views[view]}>
      {view === "eligibility" ? <>
        <p>{eligibility.length ? "Mandatory requirements are checked against your confirmed profile and answers."
          : "No mandatory requirements were extracted for this job."}</p>
        {eligibility.map((check, index) => <div className="gap-item" key={check.key + index}>
          <span className="gap-chip" data-tone={check.status === "satisfied" ? "met" : check.status === "unknown" ? "medium" : "high"}>
            {checkLabel[check.status]}
          </span>
          <p>{check.requirement}</p>
        </div>)}
      </> : <>
        <p>{view === "gaps"
          ? gaps.length ? "We couldn’t find these in your saved résumé. If you have the experience, add a specific example."
            : "No gaps found among the criteria we could assess."
          : strengths.length ? "Here’s the résumé evidence behind each match." : "No supporting résumé examples were found."}</p>
        {report[view].map((item, index) => <article className="gap-item" key={index}>
          <div className="gap-skill">
            <h4>{item.skill}</h4>
            {item.priority && <span className="gap-chip" data-tone={item.priority}>{item.priority} priority</span>}
          </div>
          <p><strong>{category[item.category]}</strong> · {item.requirement}</p>
          {item.resume_evidence && <blockquote>
            <strong>{item.resume_section || "Résumé"}</strong>
            {item.resume_evidence}
          </blockquote>}
        </article>)}
      </>}
    </section>
  </>
}
