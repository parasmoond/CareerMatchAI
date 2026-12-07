import OpeningCard from "./OpeningCard"
import { useEffect, useState } from "react"
import type { FormEvent } from "react"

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

type SearchResult = {
  filters: SearchFilters
  jobs: Opening[]
}

type Turn = {
  message: string
  result: SearchResult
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

export default function CareerAssistant({ token }: { token: string }) {
  const [message, setMessage] = useState("")
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState<SearchFilters | null>(null)
  const [loadingSaved, setLoadingSaved] = useState(true)
  const [notice, setNotice] = useState("")
  const latest = turns[turns.length - 1]?.result.filters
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
      const result = await request<SearchResult>("/assistant/search", token, {
        method: "POST",
        body: JSON.stringify({
          message: question,
          previous_filters: context,
        }),
      })

      setTurns(history => [...history, { message: question, result }])
      setMessage("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach the assistant.")
    } finally {
      setBusy(false)
    }
  }

  function startNewSearch() {
    setFreshSearch(true)
    setNotice("")
    setTurns([])
    setMessage("")
    setError("")
  }

  return (
    <section className="card" aria-labelledby="assistant-heading">
      <h2 id="assistant-heading">Career assistant</h2>
      {saved && (
        <div>
          <p><strong>Saved search:</strong> {Object.values(saved).filter(Boolean).join(" · ")}</p>
          <button type="button" disabled={busy || loadingSaved} onClick={() => savedAction("use")}>
            Use saved search
          </button>
          <button type="button" className="secondary" disabled={busy || loadingSaved} onClick={() => savedAction("forget")}>
            Forget saved search
          </button>
        </div>
      )}

      {turns.map(({ message: question, result }, index) => (
        <article className="job-match" key={index}>
          <p><strong>You:</strong> {question}</p>
          <p>
            <strong>Searched for:</strong>{" "}
            {[
              result.filters.q,
              result.filters.company,
              result.filters.location,
              result.filters.employment_type,
            ].filter(Boolean).join(" · ")}
          </p>

          {result.jobs.length === 0 ? (
            <p>No openings matched. You can ask to change or remove a filter.</p>
          ) : (
            <div className="assistant-openings">
              {result.jobs.map(job => <OpeningCard key={job.id} job={job} />)}
            </div>
          )}
        </article>
      ))}

      <form onSubmit={send}>
        <label>
          {latest ? "Refine your search" : context ? "Refine your saved search" : "What openings are you looking for?"}
          <input
            value={message}
            onChange={event => setMessage(event.target.value)}
            placeholder={context ? "Only internships" : "Show me software jobs at Optiver"}
            maxLength={500}
            disabled={busy}
            required
          />
        </label>

        <button type="submit" className={busy ? "working" : ""} disabled={busy || loadingSaved || !message.trim()}>
          {busy ? "Searching…" : "Send"}
        </button>

        {context && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={startNewSearch}
          >
            Start new search
          </button>
        )}
      </form>
      {latest && (
        <button type="button" className="secondary" disabled={busy || loadingSaved} onClick={() => savedAction("remember")}>
          {saved ? "Update saved search" : "Remember this search"}
        </button>
      )}
      {notice && <p role="status">{notice}</p>}

      {error && <p role="alert">{error}</p>}
    </section>
  )
}
