import ThemeSwitch from "./ThemeSwitch"
import { startWinterSession } from "./winterWind"
import OpeningCard from "./OpeningCard"
import Learning, { type Target } from "./Learning"
import { useEffect, useRef, useState } from "react"
import { SkillGapProvider } from "./SkillGap"
import type { FormEvent } from "react"
import "./App.css"
import "./Workspace.css"
import "./Auth.css"
import MatchingPreferences, { preferencesRequest } from "./MatchingPreferences"
import EmployerJobs from "./EmployerJobs"
import CareerAssistant, { type AssistantHandle } from "./CareerAssistant"
const sessionKey = "careermatchai.access_token"

const sections = [
  "skills", "education", "projects", "experience", "certifications",
] as const

type Section = (typeof sections)[number]

type Resume = {
  full_name: string | null
  email: string | null
} & Record<Section, string[]>

class ApiError extends Error {
  readonly statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
  }
}

async function api<T>(
  path: string,
  options: RequestInit = {},
  token = "",
): Promise<T> {
  const headers = new Headers(options.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)

  const response = await fetch(`/api${path}`, { ...options, headers })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = typeof body?.detail === "string"
      ? body.detail
      : `Request failed (${response.status}).`
    throw new ApiError(response.status, detail)
  }
  return response.json() as Promise<T>
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong."
}

function readText(form: FormData, field: string) {
  return String(form.get(field) ?? "").trim()
}


type JobMatch = {
  job: {
    id: string
    title: string
    company: string
    location: string
    work_mode: string
    employment_type: string
    description: string
    apply_url: string
    source: string | null
  }
  match_score: number | null
  pending: boolean
  checks: { key: string; quote: string; status: "unknown" | "satisfied" }[]
  evidence: {
    group: string
    requirement: string
    terms_found: string[]
    section: string | null
    excerpt: string | null
  }[]
}

type SavedOpening = {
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

export default function App() {
  const pages = ["Find jobs", "My matches", "Saved jobs", "My learning", "Assistant", "Résumé"] as const
  const [planId, setPlanId] = useState<number>()
  const [target, setTarget] = useState<Target>()
  function openLearning(id?: number, job?: Target) {
    setPlanId(id)
    setTarget(job)
    setPage("My learning")
    window.scrollTo(0, 0)
  }
  const [page, setPage] = useState<typeof pages[number]>("Find jobs")
  const assistant = useRef<AssistantHandle>(null)
  const [token, setToken] = useState(() => sessionStorage.getItem(sessionKey) ?? "")
  const [openingWorkspace, setOpeningWorkspace] = useState(false)
  useEffect(() => {
    if (!openingWorkspace) return
    const timer = window.setTimeout(() => setOpeningWorkspace(false), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 2000)
    return () => window.clearTimeout(timer)
  }, [openingWorkspace])
  const [resume, setResume] = useState<Resume | null>(null)
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState("")
  const [notice, setNotice] = useState("")
  const [dirty, setDirty] = useState(false)
  const [isSignup, setIsSignup] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [verificationEmail, setVerificationEmail] = useState("")
  const [matches, setMatches] = useState<JobMatch[] | null>(null)
  const [matchCounts, setMatchCounts] = useState<Record<string, number>>({})
  const [savedJobs, setSavedJobs] = useState<SavedOpening[] | null>(null)
  const [compareIds, setCompareIds] = useState<string[]>([])
  const comparison = compareIds.flatMap(id => savedJobs?.filter(job => job.id === id) ?? [])
  
  async function updateSavedJobs(action: "load" | "save" | "remove", jobId = "") {
  setBusy("Updating saved jobs…")
  setNotice("")

  try {
    if (action !== "load") {
      const method = action === "save" ? "PUT" : "DELETE"
      await api(
        `/jobs/saved/me/${encodeURIComponent(jobId)}`,
        { method },
        token,
      )
    }

    const rows = await api<SavedOpening[]>("/jobs/saved/me", {}, token)
    setSavedJobs(rows)
    setCompareIds(ids => ids.filter(id => rows.some(job => job.id === id)))

    if (action === "save") setNotice("Job saved.")
    if (action === "remove") setNotice("Job removed from Saved Jobs.")
  } catch (error) {
    handleError(error)
  } finally {
    setBusy("")
  }
}

  function signOut(message = "") {
    setPlanId(undefined)
    setTarget(undefined)
    setOpeningWorkspace(false)
    setShowPassword(false)
    setPage("Find jobs")
    sessionStorage.removeItem(sessionKey)
    setToken("")
    setResume(null)
    setMatches(null)
    setSavedJobs(null)
    setCompareIds([])
    setDirty(false)
    setNotice(message)
  }

  function handleError(error: unknown) {
    if (error instanceof ApiError && error.statusCode === 401 && token) {
      signOut("Your session expired. Sign in again.")
    } else {
      setNotice(errorMessage(error))
    }
  }

  useEffect(() => {
    if (!token) return

    const controller = new AbortController()
    setBusy("Loading saved résumé…")
    setNotice("")

    api<Resume>("/resumes/me", { signal: controller.signal }, token)
      .then((saved) => {
        if (controller.signal.aborted) return
        setResume(saved)
        setVersion((value) => value + 1)
        setDirty(false)
        setNotice("Loaded your saved résumé.")
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.statusCode === 404) {
          setNotice("Upload your first résumé to start a review.")
        } else if (error instanceof ApiError && error.statusCode === 401) {
          signOut("Your session expired. Sign in again.")
        } else {
          setNotice(`Could not load your résumé. ${errorMessage(error)}`)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy("")
      })

    return () => controller.abort()
  }, [token])

async function submitAuth(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  const formElement = event.currentTarget
  const form = new FormData(formElement)

  const options: RequestInit = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: readText(form, "email"),
      password: form.get("password"),
    }),
  }

  setBusy(
  !isSignup ? "Signing in…" :
  verificationEmail ? "Verifying code…" :
  "Requesting code…"
)
  setNotice("")

  try {
if (isSignup) {
  if (!verificationEmail) {
    const email = readText(form, "email")
    await api("/auth/signup-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    })
    setVerificationEmail(email)
    setNotice("Check your inbox for a 6-digit code. It expires in 10 minutes.")
    return
  }

  await api("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: verificationEmail,
      password: form.get("password"),
      code: readText(form, "code"),
    }),
  })

  formElement.reset()
  setShowPassword(false)
  setVerificationEmail("")
  setIsSignup(false)
  setNotice("Email verified. Your account is ready. Sign in to continue.")
  return
}

    const result = await api<{ access_token: string }>("/auth/login", options)
    sessionStorage.setItem(sessionKey, result.access_token)
    startWinterSession()
    setOpeningWorkspace(true)
    setToken(result.access_token)
  } catch (error) {
    handleError(error)
  } finally {
    setBusy("")
  }
}

  async function extract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const file = form.get("file")
    if (!(file instanceof File) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      setNotice("Choose a nonempty PDF of 5 MiB or less.")
      return
    }
    if (dirty && !window.confirm("Replace your unsaved edits with a new draft?")) return

    setBusy("Extracting your résumé…")
    setNotice("")
    try {
      const draft = await api<Resume>(
        "/resumes/extract", { method: "POST", body: form }, token,
      )
      setResume(draft)
      setMatches(null)
      setVersion((value) => value + 1)
      setDirty(true)
      setNotice("Draft ready. Review the fields below and save your corrections.")
    } catch (error) {
      handleError(error)
    } finally {
      setBusy("")
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const reviewed: Resume = {
      full_name: readText(form, "full_name") || null,
      email: readText(form, "email") || null,
      skills: [], education: [], projects: [], experience: [], certifications: [],
    }
    for (const section of sections) {
      reviewed[section] = readText(form, section)
        .split("\n").map((line) => line.trim()).filter(Boolean)
    }

    setBusy("Saving résumé…")
    setNotice("")
    try {
      const saved = await api<Resume>("/resumes/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewed),
      }, token)
      setResume(saved)
      setMatches(null)
      setVersion((value) => value + 1)
      setDirty(false)
      setNotice("Résumé saved. You can refresh to reload it.")
    } catch (error) {
      handleError(error)
    } finally {
      setBusy("")
    }
  }
  
  async function loadMatches(view: "recommended" | "pending" = "recommended") {
  setBusy("Finding job matches…")
  setNotice("")

  try {
    const report = await api<{ matches: JobMatch[]; counts: Record<string, number> }>(
      `/jobs/matches/me?view=${view}&explain=true`, {}, token)
    setMatchCounts(report.counts)
    setMatches(report.matches)
  } catch (error) {
    setMatches(null)
    handleError(error)
  } finally {
    setBusy("")
  }
}

  async function confirmRequirement(key: string, answer: boolean) {
    setBusy("Saving your answer…")
    try {
      const prefs = await preferencesRequest(token)
      prefs.confirmations[key] = answer
      await preferencesRequest(token, prefs)
      await loadMatches("pending")
      setNotice("Answer saved. Check your recommendations for updated results.")
    } catch (error) {
      handleError(error)
    } finally {
      setBusy("")
    }
  }

  if (token && openingWorkspace) {
    return (
      <main className="workspace-intro">
        <div role="status">
          <strong className="brand"><i aria-hidden="true" />CareerMatchAI</strong>
          <p>Opening your workspace…</p>
          <div className="intro-track" aria-hidden="true"><span /></div>
        </div>
      </main>
    )
  }

  return (
    <main className={token ? "workspace" : "auth-shell"}>
      <header>
        <strong className="brand"><i aria-hidden="true" />CareerMatchAI</strong>
        {token && <nav aria-label="Workspace" className="workspace-nav">
          {pages.map((item, index) => <button key={item} type="button" className={item === "Assistant" ? "assistant-link" : undefined} aria-current={page === item ? "page" : undefined}
            onClick={() => { setPage(item); window.scrollTo(0, 0) }}><span aria-hidden="true">{item === "My learning"
              ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1zM12 6v14"/></svg>
              : ["⌕", "◎", "▤", "", "✦", "▧"][index]}</span>{item}</button>)}
        </nav>}
        <div className="theme-actions"><ThemeSwitch />
        {token && (
          <button className="secondary account-exit" disabled={!!busy} onClick={() => {
            if (!dirty || window.confirm("Sign out and discard unsaved edits?")) signOut()
          }}>
            Sign out
          </button>
        )}</div>
      </header>

      {token && page !== "Assistant" && page !== "My learning" && <div className="masthead">
        <div className="mountain-view" aria-hidden="true" />
        <h1 key={page}>{page === "Find jobs" ? <>Find your<br /><em>next role.</em></> : page}</h1>
        {page === "Find jobs" && <button className="hero-assistant" onClick={() => setPage("Assistant")}><b aria-hidden="true">✦</b> Ask the assistant <span aria-hidden="true">↗</span></button>}
      </div>}
      {token && page !== "My learning" && <p className={busy ? "activity" : "notice"} role="status" aria-live="polite">{busy || notice}</p>}

      {!token ? (
        <form className="card login email-card" onSubmit={submitAuth}>
  <img className="auth-emblem" src="/favicon.svg" alt="" />
  <h1>{isSignup ? verificationEmail ? "Verify your email" : "Create your account" : "Sign in with email"}</h1>
  <p className="auth-intro">{isSignup ? verificationEmail ? "Enter your verification code and choose a password." : "Enter your email to get a verification code." : "Find your next role with personalized job matches."}</p>
  <label className="auth-input mail-field">
  <span className="auth-sr">Email</span>
  <input
    name="email"
    type="email"
    placeholder="Email"
    autoComplete="username"
    readOnly={isSignup && !!verificationEmail}
    required
  />
</label>

{isSignup && verificationEmail && (
  <label>
    Code sent to {verificationEmail}
    <input
      name="code"
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      required
    />
  </label>
)}

{(!isSignup || verificationEmail) && (
  <label className="auth-input lock-field">
    <span className="auth-sr">{isSignup ? "Choose a password" : "Password"}</span>
    <input
      name="password"
      type={showPassword ? "text" : "password"}
      placeholder={isSignup ? "Choose a password" : "Password"}
      autoComplete={isSignup ? "new-password" : "current-password"}
      minLength={isSignup ? 15 : undefined}
      maxLength={128}
      required
    />
    <button type="button" className="auth-eye" aria-label={showPassword ? "Hide password" : "Show password"}
      aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}><i aria-hidden="true" /></button>
  </label>
)}

  {isSignup && verificationEmail && (
  <small>Use a password between 15 and 128 characters.</small>
)}

{!isSignup && <a className="auth-forgot" href="/forgot-password">Forgot password?</a>}
<p className={busy ? "activity" : "notice"} role="status" aria-live="polite">{busy || notice}</p>
<button type="submit" className="auth-submit" disabled={!!busy}>
  {!isSignup
    ? "Sign in"
    : verificationEmail
      ? "Verify and create account"
      : "Send verification code"}
</button>

{isSignup && verificationEmail && (
  <button
    type="button"
    className="secondary"
    disabled={!!busy}
    onClick={() => {
      setVerificationEmail("")
      setNotice("Check the address. You can request another code after 60 seconds.")
    }}
  >
    Change email or request another code
  </button>
)}

<button
  type="button"
  className="secondary"
  disabled={!!busy}
  onClick={() => {
    setVerificationEmail("")
    setShowPassword(false)
    setIsSignup(!isSignup)
    setNotice("")
  }}
>
  {isSignup ? "Already have an account? Sign in" : "New here? Create an account"}
</button>


</form>
      ) : (
        <SkillGapProvider token={token} dirty={dirty}
          onBuild={job => openLearning(planId, job)}
          onResume={() => setPage("Résumé")}
          onExpired={() => signOut("Your session expired. Sign in again.")}
          onAsk={job => {
            if (!assistant.current?.prepare(job)) return false
            setPage("Assistant")
            return true
          }}>
          <div hidden={page !== "Résumé"}>
          <form className="card" onSubmit={extract}>
            <h2>Upload a PDF</h2>
            <label>
              Résumé file · up to 5 MiB and 10 pages
              <input type="file" name="file" accept=".pdf,application/pdf" required />
            </label>
            <small>Extracting sends the PDF’s text to Gemini for review.</small>
            <button disabled={!!busy}>Extract draft</button>
          </form>

          {resume && (
            <form key={version} className="card" onSubmit={save}
              onChange={() => { setDirty(true); setNotice("Unsaved changes.") }}>
              <fieldset disabled={!!busy}>
                <legend>Candidate details</legend>
                <label>Full name<input name="full_name" defaultValue={resume.full_name ?? ""} /></label>
                <label>Contact email<input name="email" type="email" defaultValue={resume.email ?? ""} /></label>

                <small>Enter one item per line in each section.</small>
                {sections.map((section) => (
                  <label key={section}>
                    {section[0].toUpperCase() + section.slice(1)}
                    <textarea name={section} rows={3}
                      defaultValue={resume[section].join("\n")} />
                  </label>
                ))}
                <button disabled={!dirty}>Save résumé</button>
              </fieldset>
            </form>
          )}

          </div>
          <div className="assistant-pane" hidden={page !== "Assistant"}><CareerAssistant ref={assistant} token={token} onOpen={openLearning} /></div>
          {page === "My learning" && <Learning token={token} planId={planId} target={target}
            onSelect={setPlanId} onDismiss={() => setTarget(undefined)} dirty={dirty}
            onResume={() => {setTarget(undefined);setPage("Résumé")}}
            onCoach={(id, title, question) => {
              if (!assistant.current?.coach(id, title, question)) return false
              setPage("Assistant")
              window.scrollTo(0, 0)
              return true
            }} />}
          <div hidden={page !== "Find jobs"}><EmployerJobs token={token} /></div>
          <div hidden={page !== "Saved jobs"}>

         <section className="card job-directory saved-directory" aria-labelledby="saved-jobs-heading">
  <div className="saved-toolbar">
  <h2 id="saved-jobs-heading">Saved openings{savedJobs && <span> ({savedJobs.length})</span>}</h2>

  <button
    type="button"
    disabled={!!busy}
    onClick={() => updateSavedJobs("load")}
  >
    {savedJobs === null ? "Show saved jobs" : "Refresh saved jobs"}
  </button>
  </div>

  {savedJobs?.length === 0 && <p>You haven’t saved any jobs yet.</p>}
  {savedJobs && savedJobs.length >= 2 && <p>Select two openings to compare ({comparison.length}/2).</p>}
  {comparison.length === 2 && <div className="comparison-scroll">
    <table className="job-comparison">
      <caption>Opening comparison</caption>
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
  </div>}

  {savedJobs?.map(job => (
    <OpeningCard job={job} key={job.id}>
      <div className="saved-actions">
      {savedJobs.length >= 2 && <label className="compare-choice">
        <input type="checkbox" aria-label={`Compare ${job.title} at ${job.company}`} checked={compareIds.includes(job.id)}
          disabled={comparison.length >= 2 && !compareIds.includes(job.id)}
          onChange={event => {
            const checked = event.target.checked
            setCompareIds(ids => checked ? [...ids, job.id].slice(0, 2) : ids.filter(id => id !== job.id))
          }} /> Compare
      </label>}

      <button
        type="button"
        className="secondary"
        disabled={!!busy}
        onClick={() => updateSavedJobs("remove", job.id)}
      >
        Remove from saved jobs
      </button>
      </div>
    </OpeningCard>
  ))}
</section>

          </div>
          <div hidden={page !== "My matches"}>
          {!resume && <section className="card"><h2>Match jobs to your résumé</h2>
            <p>Upload and review your résumé to find openings that fit your experience.</p>
            <button onClick={() => setPage("Résumé")}>Open résumé</button></section>}
          {resume && (
  <section className="card" aria-labelledby="matches-heading">
    <h2 id="matches-heading">Your job matches</h2>
    <MatchingPreferences token={token} onSaved={() => setMatches(null)} />

    {dirty ? (
      <p>Save your résumé to find matches using your latest skills.</p>
    ) : (
      <>
        <button type="button" onClick={() => loadMatches()} disabled={!!busy}>
          {matches === null ? "Show job matches" : "Refresh matches"}
        </button>
        <button type="button" className="secondary" onClick={() => loadMatches("pending")} disabled={!!busy}>Needs your input</button>

        {matches !== null && <p>{(matchCounts.active || 0) - (matchCounts.unprepared || 0) - (matchCounts.incomplete || 0)} openings have complete, current rules for matching.</p>}
        {matches?.length === 0 && <div role="status">
          <p>{matchCounts.active || 0} active openings checked · {matchCounts.recommended || 0} recommended · {matchCounts.pending || 0} need your input.</p>
          <ul>
            {Object.entries({
              unprepared: "awaiting current job rules",
              incomplete: "with incomplete job rules",
              role: "outside your selected roles",
              level: "outside your selected levels or with unknown seniority",
              eligibility: "excluded by a mandatory requirement",
              evidence: "without recognized work or capability evidence in your résumé",
            }).filter(([key]) => matchCounts[key]).map(([key, label]) =>
              <li key={key}>{matchCounts[key]} {label}</li>)}
          </ul>
          {!!matchCounts.pending && <p>Open “Needs your input” to review outstanding requirements.</p>}
        </div>}

        {matches?.map((match) => (
          <OpeningCard job={match.job} key={match.job.id}>
            {match.pending || match.match_score == null ? (
              <div><strong className="opening-status">{match.pending ? "Needs your input" : "Score unavailable"}</strong></div>
            ) : (
              <div className="alignment-meter" role="meter" aria-label="Résumé alignment"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={match.match_score}>
                <svg viewBox="0 0 80 80" aria-hidden="true">
                  <circle cx="40" cy="40" r="35" className="alignment-track" />
                  <circle cx="40" cy="40" r="35" pathLength="100" className="alignment-fill"
                    strokeDasharray={`${match.match_score} 100`} transform="rotate(-90 40 40)" />
                </svg>
                <span aria-hidden="true"><b>{match.match_score}<small>%</small></b>Alignment</span>
              </div>
            )}

            {!match.pending && (
  <button
    type="button"
    className="secondary"
    disabled={!!busy || !!savedJobs?.some(job => job.id === match.job.id)}
    onClick={() => updateSavedJobs("save", match.job.id)}
  >
    {savedJobs?.some(job => job.id === match.job.id) ? "Saved" : "Save job"}
  </button>
)}

            <details>
              <summary>Full job description</summary>
              <p style={{ whiteSpace: "pre-line" }}>{match.job.description}</p>
            </details>
            {match.checks.map(check => <div key={check.key}>
              <p><strong>{check.status === "satisfied" ? "Confirmed" : "Do you meet this requirement?"}</strong> {check.quote}</p>
              {check.status === "unknown" && <>
                <button disabled={!!busy} onClick={() => confirmRequirement(check.key, true)}>Yes, I meet it</button>
                <button className="secondary" disabled={!!busy} onClick={() => confirmRequirement(check.key, false)}>No</button>
              </>}
            </div>)}
            {match.evidence.length > 0 && (
              <details>
                <summary>How this matches your résumé</summary>
                <p>Role alignment, demonstrated work, capabilities and preferences are weighted 35:35:20:10. Only applicable categories count.</p>
                <dl className="job-match-skills">
                  {match.evidence.map((item) => (
                    <div key={item.group + ":" + item.requirement}>
                      <dt>{item.group}: {item.requirement}</dt>
                      <dd>
                        {item.group === "Check eligibility"
                          ? "Confirm with the employer; excluded from the score."
                          : item.excerpt
                            ? <>Concept: {item.terms_found.join(", ")}. From {item.section}: <q>{item.excerpt}</q></>
                            : "No supporting concept found in one résumé entry."}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </OpeningCard>
        ))}
      </>
    )}
  </section>
)}

          </div>
        </SkillGapProvider>
      )}
    </main>
  )
}
