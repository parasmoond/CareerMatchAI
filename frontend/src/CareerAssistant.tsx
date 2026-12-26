import OpeningCard from "./OpeningCard"
import { jobLocationHeaders } from "./session"
import "./PreferenceCard.css"
import { savePreview, type ChatPreview } from "./roadmaps"
import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState } from "react"
import type { FormEvent, Ref } from "react"

const MarkdownReply = lazy(() => import("./MarkdownReply"))

function Answer({ text }: { text?: string }) {
  if (!text) return null
  return <Suspense fallback={<p role="status">Formatting response…</p>}>
    <MarkdownReply text={text} />
  </Suspense>
}

type SearchFilters = {
  q: string
  company: string
  location: string
  employment_type: string
}

type Opening = {
  id: string
  title: string
  company: string
  location: string
  apply_url: string | null
}

function OpeningIndex({ jobs }: { jobs: Opening[] }) {
  if (jobs.length < 3) return null
  return <label className="answer-index">
    <span>{jobs.length} roles</span>
    <select aria-label="Jump to an opening" defaultValue="" onChange={event => {
      const select = event.currentTarget
      const list = select.closest(".assistant-openings")!
      const history = select.closest(".chat-history")!
      const card = list.querySelectorAll<HTMLElement>(".opening-card")[Number(select.value)]
      if (!card) return
      const top = history.scrollTop + card.getBoundingClientRect().top - history.getBoundingClientRect().top
      history.scrollTo({top:top - 68, behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"})
      card.focus({preventScroll:true})
      select.value = ""
    }}>
      <option value="" disabled>Jump to a role</option>
      {jobs.map((job, i) => <option key={job.id} value={i}>{i + 1}. {job.title} · {job.company}</option>)}
    </select>
  </label>
}

type Field = "roles" | "levels" | "preferred_location"
type Fields = Partial<Record<Field, string[] | string | null>>
type PreferenceProposal = {
  request: {action: string; value: string | null}
  before: Fields
  after: Fields
  version: string
}

const fieldNames = {roles: "Target roles", levels: "Seniority", preferred_location: "Preferred location"}
const levelNames: Record<string, string> = {intern:"Intern", entry:"Entry level", mid:"Mid-level", senior:"Senior", lead:"Lead"}
function displayValue(key: Field, value: Fields[Field]) {
  if (Array.isArray(value)) {
    if (!value.length) return key === "levels" ? "Any level" : "No roles selected"
    return value.map(v => key === "levels" ? levelNames[v] ?? v : v).join(", ")
  }
  return value || "Any location"
}

function PreferenceDiff({change}: {change: PreferenceProposal}) {
  return <div className="pref-diff">
    {(Object.keys(change.after) as Field[]).map(key => <div key={key}>
      <h3>{fieldNames[key]}</h3>
      <div className="pref-values">
        <div><small>Current</small>{displayValue(key,change.before[key])}</div>
        <span aria-hidden="true">→</span>
        <div><small>Proposed</small>{displayValue(key,change.after[key])}</div>
      </div>
    </div>)}
  </div>
}

type SearchResult = {
  roadmap_preview?: ChatPreview | null
  filters: SearchFilters
  intent?: "chat" | "search" | "recommend" | "propose_preferences"
  answer?: string
  proposal?: PreferenceProposal | null
  matches?: {
    job: Opening
    pending: boolean
    match_score: number | null
    evidence: { requirement: string; section: string | null; excerpt: string | null }[]
    checks: { key: string; quote: string; status: string }[]
  }[]
  jobs: Opening[]
}

type Turn = {
  savedPlan?: number
  message: string
  requestMessage?: string
  result: SearchResult
  decision?: "saved" | "cancelled" | "stale"
}

const prompts = [
  { title: "Find my matches", text: "Which jobs fit my résumé, and why?", icon: "M12 2v4m0 12v4M2 12h4m12 0h4M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0" },
  { title: "Explore internships", text: "Show me internships in India", icon: "M3 7h18v13H3zM8 7V4h8v3M3 11q9 4 18 0M12 12v3" },
  { title: "Set my preferences", text: "Help me choose a target role and location", icon: "M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0" },
]

function AssistantMark() {
  return <svg className="assistant-mark" aria-hidden="true" viewBox="0 0 120 110" fill="none">
    <defs>
      <linearGradient id="iris" x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#72efd0"/><stop offset=".38" stopColor="#39b4cd"/>
        <stop offset=".7" stopColor="#766bed"/><stop offset="1" stopColor="#e88cdf"/>
      </linearGradient>
    </defs>
    <g stroke="url(#iris)" strokeWidth="1.25">
      {Array.from({length: 16}, (_, i) => <ellipse key={i} cx="60" cy="55" rx="47" ry="27"
        opacity={.45 + i * .03} transform={`rotate(${i * 11.25} 60 55)`} />)}
    </g>
    <path fill="url(#iris)" d="M60 33Q63 52 82 55Q63 58 60 77Q57 58 38 55Q57 52 60 33M102 9Q103 18 112 19Q103 20 102 29Q101 20 92 19Q101 18 102 9M13 75Q14 81 20 82Q14 83 13 89Q12 83 6 82Q12 81 13 75"/>
  </svg>
}

class StalePreference extends Error {}
async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { ...jobLocationHeaders(path), Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    if (response.status === 401) throw new Error("Your session expired. Sign in again.")
    if (response.status === 409 && path === "/profile/preferences/confirm") throw new StalePreference()
    throw new Error(typeof body?.detail === "string" ? body.detail : `Request failed (${response.status}).`)
  }
  return response.json()
}

type SelectedJob = Pick<Opening, "id" | "title" | "company">
export type AssistantHandle = {
  prepare: (job: SelectedJob) => boolean
  coach: (id: number, title: string, question: string) => boolean
}

type ChatProps = {
  token: string
  ref?: Ref<AssistantHandle>
  onOpen: (id: number) => void
  onPreferencesChanged: () => void
  showMatches: () => void
  preferenceDraft: boolean
  profileBusy: boolean
}
export default function CareerAssistant({ token, ref, onOpen, onPreferencesChanged, showMatches, preferenceDraft, profileBusy }: ChatProps) {
  const [message, setMessage] = useState("")
  const [selectedJob, setSelectedJob] = useState<SelectedJob | null>(null)
  const [selectedPlan, setSelectedPlan] = useState<{id: number; title: string} | null>(null)
  const jobContext = selectedPlan ? `\nSaved roadmap ID: ${selectedPlan.id}` : selectedJob ? `\nSelected job ID: ${selectedJob.id}` : ""
  const label = selectedPlan?.title ?? (selectedJob && `${selectedJob.title} · ${selectedJob.company}`)
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState<SearchFilters | null>(null)
  const [loadingSaved, setLoadingSaved] = useState(true)
  const [notice, setNotice] = useState("")
  const lastSearch = [...turns].reverse().find(({ result, decision }) =>
  decision === "saved" ||
  result.intent === "search" ||
  result.intent === "recommend" ||
  result.intent === undefined
)
  const latest = lastSearch?.decision === "saved" ? undefined : lastSearch?.result.filters
  const [freshSearch, setFreshSearch] = useState(false)
  const context = latest ?? (freshSearch ? null : saved)

  useEffect(() => {
    const controller = new AbortController()
    request<SearchFilters | null>("/assistant/saved-search", token, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setSaved(value) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setLoadingSaved(false) })
    return () => controller.abort()
  }, [token])

  async function savedAction(action: "remember" | "use" | "forget") {
    setBusy(true)
    setError("")
    setNotice("")
    try {
      if (action === "remember" && latest) {
        const value = await request<SearchFilters>("/assistant/saved-search", token, {
          method: "PUT", body: JSON.stringify(latest),
        })
        setSaved(value)
        setNotice("Search remembered.")
      } else if (action === "use" && saved) {
        const jobs = await request<Opening[]>("/jobs/search", token, {
          method: "POST", body: JSON.stringify({ ...saved, mode: "keyword", offset: 0 }),
        })
        setTurns(history => [...history, {
          message: "Use my saved search", result: { filters: saved, jobs: jobs.slice(0, 10) },
        }])
      } else if (action === "forget") {
        await request("/assistant/saved-search", token, { method: "DELETE" })
        setSaved(null)
        setNotice("Saved search cleared.")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Saved search request failed.")
    } finally {
      setBusy(false)
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const question = message.trim()
    if (!question || busy || loadingSaved) return

    setNotice("")
    setBusy(true)
    setError("")

    try {
const result = await request<SearchResult>("/assistant/chat", token, {
  method: "POST",
  body: JSON.stringify({
    message: question + jobContext,
    previous_filters: context,
    history: turns.slice(-6).map(turn => {
      const previous = turn.result
      const openings = previous.intent === "recommend"
        ? (previous.matches ?? []).map(match => match.job)
        : previous.jobs

      const summary = [
        turn.savedPlan ? `Saved roadmap ID: ${turn.savedPlan}` : previous.roadmap_preview && `Temporary preview ID: ${previous.roadmap_preview.preview_id}`,
        previous.proposal && (turn.decision === "saved"
          ? `Confirmed preference change: ${JSON.stringify(previous.proposal.after)}`
          : "Preference proposal closed without saving."),
        previous.answer,
        openings.length > 0 && openings.map(
          (job, index) => `${index + 1}. ${job.title} at ${job.company}`
        ).join("\n"),
      ].filter(Boolean).join("\n")

      return {
        question: turn.requestMessage ?? turn.message,
        answer: summary.slice(0, 2000),
        shown_job_ids: openings.slice(0, 15).map(job => job.id),
      }
    }),
  }),
})

      const display = label ? `${label}\n${question}` : question
      setSelectedPlan(null)
      setTurns(history => [...history, { message: display, requestMessage: question + jobContext, result }])
      setSelectedJob(null)
      setMessage("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach the assistant.")
    } finally {
      setBusy(false)
    }
  }

  const [saving, setSaving] = useState<number | null>(null)
  async function keepPlan(index: number, preview: ChatPreview) {
    if (saving !== null || busy) return
    setSaving(index)
    setError("")
    try {
      const {roadmap_id} = await savePreview(token, preview.preview_id)
      setTurns(items => items.map(t => t.result.roadmap_preview?.preview_id === preview.preview_id
        ? {...t, savedPlan: roadmap_id} : t))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this roadmap.")
    } finally {
      setSaving(null)
    }
  }

  function markDecision(index: number, decision: "saved" | "cancelled" | "stale") {
    setTurns(history => history.map((turn, i) => i === index ? { ...turn, decision } : turn))
  }

  async function savePreferences(index: number, proposal: PreferenceProposal) {
    if (busy || preferenceDraft || profileBusy || index !== turns.length - 1 || turns[index].decision) return
    setBusy(true)
    setError("")
    setNotice("")
    try {
      await request("/profile/preferences/confirm", token, { method: "POST", body: JSON.stringify(proposal) })
      if (token !== sessionStorage.getItem("careermatchai.access_token")) return
      markDecision(index, "saved")
      setFreshSearch(true)
      onPreferencesChanged()
    } catch (err) {
      if (err instanceof StalePreference) {
        markDecision(index, "stale")
        return
      }
      setError(err instanceof Error ? err.message : "Could not save preferences.")
    } finally {
      setBusy(false)
    }
  }

  const historyRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => ({
    coach(id, title, question) {
      if (busy || (message.trim() && !window.confirm("Replace your unsent assistant draft?"))) return false
      setSelectedPlan({id, title})
      setSelectedJob(null)
      setMessage(question)
      setError("")
      setNotice("")
      requestAnimationFrame(() => inputRef.current?.focus())
      return true
    },
    prepare(job) {
      const question = "Which skill gaps should I address first for this job? Give me a practical plan."
      if (busy || (message.trim() && message !== question &&
        !window.confirm("Replace your unsent assistant draft with this question?"))) return false
      setSelectedPlan(null)
      setSelectedJob(job)
      setMessage(question)
      setError("")
      setNotice("")
      requestAnimationFrame(() => inputRef.current?.focus())
      return true
    },
  }), [busy, message])
  useEffect(() => {
    const history = historyRef.current
    const lastTurn = history?.querySelector<HTMLElement>(".chat-turn:last-of-type")
    if (history && lastTurn) history.scrollTop = lastTurn.offsetTop
  }, [turns.length])

  function startNewSearch() {
    setSelectedPlan(null)
    setSelectedJob(null)
    setFreshSearch(true)
    setNotice("")
    setTurns([])
    setMessage("")
    setError("")
  }

  return (
    <section className="chat-shell" aria-labelledby="assistant-heading">
      <div className="chat-heading">
        <img src="/favicon.svg" alt="" width="36" height="36" />
      <h1 id="assistant-heading">Career assistant</h1>
        <button type="button" className="secondary" disabled={busy} onClick={() => { startNewSearch(); inputRef.current?.focus() }}><span aria-hidden="true">＋ </span>New chat</button>
      </div>
      <div className="chat-history" ref={historyRef} role="region" aria-label="Conversation" tabIndex={0}>
      {saved && (
        <div className="chat-saved">
          <p><strong>Saved search</strong> {Object.values(saved).filter(Boolean).join(" · ")}</p>
          <button type="button" disabled={busy || loadingSaved} onClick={() => savedAction("use")}>
            Use saved search
          </button>
          <button type="button" className="secondary" disabled={busy || loadingSaved} onClick={() => savedAction("forget")}>
            Forget saved search
          </button>
        </div>
      )}

      {!turns.length && !label && <div className="chat-welcome">
        <AssistantMark />
        <h2>How can I <em>help?</em></h2>
        <p>Tell me what you’d like to do, or ask why a job matches your résumé.</p>
        <div className="chat-prompts">
          {prompts.map(prompt =>
            <button type="button" className="secondary" key={prompt.title} disabled={busy}
              onClick={() => { setMessage(prompt.text); inputRef.current?.focus() }}>
              <svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor"
                strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round"><path d={prompt.icon}/></svg>
              <span>{prompt.title}</span><span aria-hidden="true">↗</span>
            </button>)}
        </div>
      </div>}
      {!turns.length && label && <div className="chat-welcome">
        <AssistantMark />
        <h2>{selectedPlan ? <>Let’s work on <em>your roadmap.</em></> : <>Build a plan for <em>this role.</em></>}</h2>
        <p>{selectedPlan ? "Edit the question below or send it as written. I’ll use your roadmap to answer." : "Add how much time you can study each day, then send your request."}</p>
      </div>}
      {turns.map(({ message: question, result, decision, savedPlan }, index) =>
  result.intent === "chat" || result.roadmap_preview ? (
    <article className="chat-turn" key={index}>
      <p className="chat-question">{question}</p>
      <Answer text={result.answer} />
      {result.roadmap_preview && <div className="learn-chat">
        <span className="learn-kicker">{savedPlan ? "✓ Saved in My learning" : "Roadmap preview · available for 24 hours"}</span>
        <h3>{result.roadmap_preview.title}</h3>
        <p>{result.roadmap_preview.duration_weeks} wk · {result.roadmap_preview.total_tasks} tasks · {result.roadmap_preview.total_study_hours}h estimated</p>
        {savedPlan ? <button onClick={() => onOpen(savedPlan)}>Open roadmap ↗</button> :
          <button disabled={busy || saving !== null} onClick={() => keepPlan(index, result.roadmap_preview!)}>
            {saving === index ? "Saving…" : "Save roadmap"}
          </button>}
      </div>}
    </article>
  ) : result.intent === "propose_preferences" && result.proposal ? (
        <article className="chat-turn" key={index}>
          <p className="chat-question"><span className="auth-sr">You: </span>{question}</p>
          <Answer text={result.answer} />
          <section className="pref-review" aria-label="Matching preference change">
            <div className="learn-kicker">My matches · {result.proposal.request.action.replaceAll("_"," ")}</div>
            <PreferenceDiff change={result.proposal} />
            {decision === "saved" ? <div className="pref-actions"><strong role="status">✓ Preferences saved</strong>
              <button className="secondary" onClick={showMatches}>View my matches →</button></div>
              : decision === "stale" ? <p role="status">Your preferences changed elsewhere. Ask again to review the latest values.</p>
              : decision === "cancelled" || index !== turns.length-1 ? <p role="status">Closed without saving.</p>
              : <>
                {preferenceDraft && <p>You have unsaved edits. Save or discard them in My matches first.</p>}
                <div className="pref-actions">
                  {preferenceDraft ? <button onClick={showMatches}>Review edits</button> :
                    <button disabled={busy || profileBusy} onClick={() => savePreferences(index, result.proposal!)}>Confirm change</button>}
                  <button disabled={busy} className="secondary" onClick={()=>{setError("");markDecision(index,"cancelled")}}>Cancel</button>
                </div>
              </>}
          </section>
        </article>
      ) : (
        <article className="chat-turn" key={index}>
          <p className="chat-question"><span className="auth-sr">You: </span>{question}</p>
          <Answer text={result.answer} />
          <p>
            <strong>{result.intent === "recommend" ? "Résumé matches:" : "Searched for:"}</strong>{" "}
            {[
              result.filters.q,
              result.filters.company,
              result.filters.location,
              result.filters.employment_type,
            ].filter(Boolean).join(" · ") || "Your matching preferences"}
          </p>

          {result.intent === "recommend" ? (
            <div className="assistant-openings">
              {!result.matches?.length && <p>No prepared openings met these filters and your matching preferences.</p>}
              <OpeningIndex jobs={result.matches?.map(match => match.job) ?? []} />
              {result.matches?.map(match => (
                <OpeningCard key={match.job.id} job={match.job}>
                  <strong className="opening-status" data-ready={!match.pending}>
                    {match.pending ? "Needs your input" : `${match.match_score}% alignment`}
                  </strong>
                  {match.evidence.filter(item => item.excerpt).slice(0, 3).map((item, i) =>
                    <p key={i}><strong>{item.requirement}</strong><br />Your {item.section}: <q>{item.excerpt}</q></p>
                  )}
                  {match.pending && <details open><summary>Requirements to confirm in My matches</summary>
                    <ul>{match.checks.filter(check => check.status === "unknown").map(check =>
                      <li key={check.key}>{check.quote}</li>)}</ul>
                  </details>}
                </OpeningCard>
              ))}
            </div>
          ) : result.jobs.length === 0 ? (
            <p>No openings matched. You can ask to change or remove a filter.</p>
          ) : (
            <div className="assistant-openings">
              <OpeningIndex jobs={result.jobs} />
              {result.jobs.map(job => <OpeningCard key={job.id} job={job} />)}
            </div>
          )}
        </article>
      ))}

      {latest && Object.values(latest).some(Boolean) && (
        <button type="button" className="secondary" disabled={busy || loadingSaved} onClick={() => savedAction("remember")}>
          {saved ? "Update saved search" : "Remember this search"}
        </button>
      )}
      </div>
      <div className="chat-footer">
      {busy && <p className="chat-thinking" role="status"><span aria-hidden="true">✦</span> Working on it…</p>}
      {notice && <p role="status">{notice}</p>}

      {error && <p role="alert">{error}</p>}
        {label && <div className="chat-context">
          <span>{label}</span>
          <button type="button" disabled={busy} aria-label="Remove selection" onClick={() => {
            setSelectedPlan(null)
            setSelectedJob(null)
            inputRef.current?.focus()
          }}>×</button>
        </div>}
        <form className="chat-composer" onSubmit={send}>
          <textarea ref={inputRef} aria-label="Message the career assistant" rows={2} enterKeyHint="send"
            value={message} maxLength={500 - jobContext.length} placeholder="Ask about a job or your résumé…"
            onChange={event => setMessage(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (!busy && !loadingSaved && message.trim()) event.currentTarget.form?.requestSubmit()
              }
            }} readOnly={busy} />
          <button type="submit" aria-label="Send message" disabled={busy || loadingSaved || !message.trim()}>
            {busy ? "…" : <svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"><path d="M12 20V4m-7 7 7-7 7 7"/></svg>}
          </button>
        </form>
      </div>
    </section>
  )
}
