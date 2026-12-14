import OpeningCard from "./OpeningCard"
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

type PreferenceProposal = {
  target_role?: string | null
  preferred_location?: string | null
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
  decision?: "saved" | "cancelled"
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

async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    if (response.status === 401) throw new Error("Your session expired. Sign in again.")
    throw new Error(typeof body?.detail === "string" ? body.detail : `Request failed (${response.status}).`)
  }
  return response.json()
}

type SelectedJob = Pick<Opening, "id" | "title" | "company">
export type AssistantHandle = {
  prepare: (job: SelectedJob) => boolean
  coach: (id: number, title: string, question: string) => boolean
}

export default function CareerAssistant({ token, ref, onOpen }: { token: string; ref?: Ref<AssistantHandle>; onOpen: (id: number) => void }) {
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
  const lastSearch = [...turns].reverse().find(({ result }) =>
  result.intent === "search" ||
  result.intent === "recommend" ||
  result.intent === undefined
)
  const latest = lastSearch?.result.filters
  const [freshSearch, setFreshSearch] = useState(false)
  const context = latest ?? (freshSearch ? null : saved)

  useEffect(() => {
    const controller = new AbortController()
    setLoadingSaved(true)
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
        previous.answer,
        previous.proposal && `Proposed preferences: ${JSON.stringify(previous.proposal)}`,
        turn.decision && `Candidate decision: ${turn.decision}`,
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

  function markDecision(index: number, decision: "saved" | "cancelled") {
    setTurns(history => history.map((turn, i) => i === index ? { ...turn, decision } : turn))
  }

  async function savePreferences(index: number, proposal: PreferenceProposal) {
    if (busy || index !== turns.length - 1 || turns[index].decision) return
    const changes: PreferenceProposal = {}
    if (proposal.target_role) changes.target_role = proposal.target_role
    if (proposal.preferred_location) changes.preferred_location = proposal.preferred_location
    setBusy(true)
    setError("")
    try {
      await request("/profile/preferences", token, { method: "PATCH", body: JSON.stringify(changes) })
      markDecision(index, "saved")
    } catch (err) {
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
        <h2>What’s your <em>next move?</em></h2>
        <p>Explore openings, compare them with your résumé, or refine your search.</p>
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
        <h2>Plan your <em>next steps.</em></h2>
        <p>{selectedPlan ? "Review your question, then send it to get guidance for this roadmap." : "Review the question below, then send it to get a plan for this role."}</p>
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
          <h3>Save these matching preferences?</h3>
          <ul>
            {result.proposal.target_role && <li>Replace your selected roles with <strong>{result.proposal.target_role}</strong>.</li>}
            {result.proposal.preferred_location && <li>Set your preferred location to <strong>{result.proposal.preferred_location}</strong>.</li>}
          </ul>
          {decision === "saved" ? <p role="status">Preferences saved. Refresh My matches to use them.</p>
            : decision === "cancelled" || index !== turns.length - 1 ? <p>Proposal closed.</p>
            : <div className="saved-actions">
                <button type="button" disabled={busy} onClick={() => savePreferences(index, result.proposal!)}>Save preferences</button>
                <button type="button" disabled={busy} className="secondary" onClick={() => { setError(""); markDecision(index, "cancelled") }}>Cancel</button>
              </div>}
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
          <textarea ref={inputRef} aria-label="Message the career assistant" rows={2}
            value={message} maxLength={500 - jobContext.length} placeholder="Ask about jobs, your résumé, or preferences…"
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
