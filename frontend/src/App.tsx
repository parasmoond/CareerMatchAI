import Icon from "./Icon"
import AuthScenery from "./AuthScenery"
import { EmailField, PasswordField } from "./AuthFields"
import ThemeSwitch from "./ThemeSwitch"
import ProfileMenu from "./ProfileMenu"
import QuickJump from "./QuickJump"
import { navIcons, workspacePages as pages } from "./navigation"
import { startWinterSession } from "./winterWind"
import OpeningCard from "./OpeningCard"
import Learning, { type Target } from "./Learning"
import { Fragment, useEffect, useRef, useState } from "react"
import { SkillGapProvider } from "./SkillGap"
import type { FormEvent } from "react"
import "./App.css"
import "./Workspace.css"
import "./Auth.css"
import MatchingPreferences from "./MatchingPreferences"
import { preferencesRequest } from "./preferences"
import EmployerJobs from "./EmployerJobs"
import ResultNavigator from "./ResultNavigator"
import CareerAssistant, { type AssistantHandle } from "./CareerAssistant"
import { jobLocationHeaders, noticeVersion, sessionKey } from "./session"

import DeskBanner from "./DeskBanner"
import MatchGuide from "./MatchGuide"
import SavedDesk, { type SavedOpening } from "./SavedDesk"
import ResumeDesk from "./ResumeDesk"
import { sections, type Resume } from "./resume"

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
  for (const [key, value] of Object.entries(jobLocationHeaders(path))) headers.set(key, value)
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


type Vote = -1 | 0 | 1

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
  feedback: Vote
  checks: { key: string; quote: string; status: "unknown" | "satisfied" }[]
  evidence: {
    group: string
    requirement: string
    terms_found: string[]
    section: string | null
    excerpt: string | null
  }[]
}

function evidenceTerms(match: JobMatch) {
  return Array.from(new Set(match.evidence
    .filter(item => item.excerpt && item.group !== "Check eligibility")
    .flatMap(item => item.terms_found))).slice(0, 5)
}

export default function App() {
  const [planId, setPlanId] = useState<number>()
  const [target, setTarget] = useState<Target>()
  function openLearning(id?: number, job?: Target) {
    setPlanId(id)
    setTarget(job)
    navigate("My learning")
  }
  const [page, setPage] = useState<typeof pages[number]>("Find jobs")
  // On iOS the keyboard shrinks the visual viewport while 100dvh stays tall.
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport || page !== "Assistant") return
    const root = document.documentElement
    const fitChat = () => {
      if (viewport.scale === 1 && viewport.height < window.innerHeight - 80) {
        root.style.setProperty("--chat-viewport", viewport.height + "px")
      } else {
        root.style.removeProperty("--chat-viewport")
      }
    }
    fitChat()
    viewport.addEventListener("resize", fitChat)
    return () => {
      viewport.removeEventListener("resize", fitChat)
      root.style.removeProperty("--chat-viewport")
    }
  }, [page])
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
  const [busy, setBusy] = useState(token ? "Loading saved résumé…" : "")
  const [notice, setNotice] = useState("")
  useEffect(() => {
    if (!token || !notice || busy) return
    const timer = window.setTimeout(() => setNotice(""), 6500)
    return () => window.clearTimeout(timer)
  }, [notice, token, busy])
  const [dirty, setDirty] = useState(false)
  const [isSignup, setIsSignup] = useState(() => window.location.pathname === "/signup" && !token)
  useEffect(() => {
    const path = token ? "/" : isSignup ? "/signup" : "/login"
    if (window.location.pathname !== path) window.history.replaceState(null, "", path)
    document.title = "CareerMatchAI · " + (token ? page : isSignup ? "Sign up" : "Sign in")
  }, [token, isSignup, page])
  const [verificationEmail, setVerificationEmail] = useState("")
  const [matches, setMatches] = useState<JobMatch[] | null>(null)
  const [feedbackNotice, setFeedbackNotice] = useState<{ jobId: string; text: string } | null>(null)
  const [preferenceDraft, setPreferenceDraft] = useState(false)
  const [preferenceRevision, setPreferenceRevision] = useState(0)
  const matchSequence = useRef(0)
  const [matchView, setMatchView] = useState<"pending" | "recommended">("recommended")
  const [matchCounts, setMatchCounts] = useState<Record<string, number>>({})
  const [matchLocation, setMatchLocation] = useState("")
  const [savedJobs, setSavedJobs] = useState<SavedOpening[] | null>(null)
  const savedSequence = useRef(0)
  
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    const sequence = ++savedSequence.current
    api<SavedOpening[]>("/jobs/saved/me", {signal: controller.signal}, token)
      .then(rows => {
        if (!controller.signal.aborted && sequence === savedSequence.current) setSavedJobs(rows)
      })
      .catch(() => { /* Saved jobs has a manual retry. Other pages stay usable. */ })
    return () => controller.abort()
  }, [token, preferenceRevision])

  async function updateSavedJobs(action: "load" | "save" | "remove", jobId = "") {
  const sequence = ++savedSequence.current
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
    if (sequence !== savedSequence.current) return
    setSavedJobs(rows)

    if (action === "save") setNotice("Job saved.")
    if (action === "remove") setNotice("Job removed from Saved Jobs.")
  } catch (error) {
    handleError(error)
  } finally {
    setBusy("")
  }
}

  function signOut(message = "") {
    savedSequence.current++
    matchSequence.current++
    setFeedbackNotice(null)
    setBusy("")
    setPreferenceDraft(false)
    setPlanId(undefined)
    setTarget(undefined)
    setOpeningWorkspace(false)
    setPage("Find jobs")
    sessionStorage.removeItem(sessionKey)
    setToken("")
    setResume(null)
    setMatches(null)
    setSavedJobs(null)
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

    api<Resume>("/resumes/me", { signal: controller.signal }, token)
      .then((saved) => {
        if (controller.signal.aborted) return
        setResume(saved)
        setVersion((value) => value + 1)
        setDirty(false)
        setNotice("")
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.statusCode === 404) {
          setNotice("")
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
  let signedIn = false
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
    return
  }

  await api("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: verificationEmail,
      signup_notice: form.get("signup_notice"),
      password: form.get("password"),
      code: readText(form, "code"),
    }),
  })

  formElement.reset()
  setVerificationEmail("")
  setIsSignup(false)
  setNotice("Email verified. Your account is ready. Sign in to continue.")
  return
}

    const result = await api<{ access_token: string }>("/auth/login", options)
    sessionStorage.setItem(sessionKey, result.access_token)
    startWinterSession()
    setOpeningWorkspace(true)
    signedIn = true
    setToken(result.access_token)
  } catch (error) {
    handleError(error)
  } finally {
    setBusy(signedIn ? "Loading saved résumé…" : "")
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
      setNotice("Résumé saved.")
    } catch (error) {
      handleError(error)
    } finally {
      setBusy("")
    }
  }
  
  function preferencesChanged() {
    setPreferenceDraft(false)
    setPreferenceRevision(v => v+1)
    setMatches(null)
    setMatchCounts({})
    if (resume && !dirty) void loadMatches()
  }

  async function rateJob(jobId: string, vote: Vote) {
    const sequence = ++matchSequence.current
    setBusy("Saving feedback…")
    setNotice("")
    setFeedbackNotice({ jobId, text: "Saving…" })
    try {
      const saved = await api<{ vote: Vote }>("/jobs/feedback/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_id: jobId, vote }),
      }, token)
      if (sequence !== matchSequence.current) return
      setMatches(current => current?.map(match =>
        match.job.id === jobId ? { ...match, feedback: saved.vote } : match
      ) ?? null)
      setFeedbackNotice({
        jobId,
        text: saved.vote ? "Feedback saved. Refresh matches to update the order." : "Feedback removed.",
      })
    } catch (error) {
      if (sequence !== matchSequence.current) return
      if (error instanceof ApiError && error.statusCode === 401) handleError(error)
      else setFeedbackNotice({ jobId, text: errorMessage(error) })
    } finally {
      if (sequence === matchSequence.current) setBusy("")
    }
  }

  async function loadMatches(view: "recommended" | "pending" = "recommended") {
  const sequence = ++matchSequence.current
  setFeedbackNotice(null)
  setBusy("Finding job matches…")
  setNotice("")

  try {
    const report = await api<{ matches: JobMatch[]; counts: Record<string, number>; priority_location: string }>(
      `/jobs/matches/me?view=${view}&explain=true`, {}, token)
    if (sequence !== matchSequence.current) return
    setMatchView(view)
    setMatchCounts(report.counts)
    setMatchLocation(report.priority_location)
    setMatches(report.matches)
  } catch (error) {
    if (sequence !== matchSequence.current) return
    setMatches(null)
    handleError(error)
  } finally {
    if (sequence === matchSequence.current) setBusy("")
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

  function navigate(item: typeof pages[number]) {
    setPage(item)
    window.scrollTo(0,0)
  }
  function logout() {
    if (!dirty || window.confirm("Sign out and discard unsaved edits?")) signOut()
  }
  return (
    <main data-page={token ? page : undefined} className={token ? "workspace" : "auth-shell"}>
      <header>
        {token ? <strong className="brand"><i aria-hidden="true" />CareerMatchAI</strong>
          : <a className="brand" href="/" aria-label="CareerMatchAI home"><i aria-hidden="true" />CareerMatchAI</a>}
        {token && <QuickJump saved={savedJobs} navigate={navigate}/>}
        {token && <nav aria-label="Workspace" className="workspace-nav">
          {pages.map((item, index) => <Fragment key={item}>
            {item === "Find jobs" && <span className="nav-section">Job search</span>}
            {item === "My learning" && <span className="nav-section">Career tools</span>}
            <button type="button" aria-label={item}
            className={item === "Assistant" ? "assistant-link" : undefined}
            aria-current={page === item ? "page" : undefined}
            onClick={() => navigate(item)}>
            <Icon name={navIcons[index]} size={20} /><span className="nav-label">{item}</span><span aria-hidden="true" className="nav-short">{["Jobs","Matches","Saved","Learn","AI chat","Résumé"][index]}</span>
            {item === "Saved jobs" && !!savedJobs?.length && <span aria-hidden="true" className="nav-count">{savedJobs.length}</span>}
          </button></Fragment>)}
        </nav>}
        <div className="theme-actions"><ThemeSwitch />
        {token && <div className="profile-strip">
          <ProfileMenu key={token} token={token} resumeName={resume?.full_name?.trim()} navigate={navigate}
            busy={!!busy} logout={logout} saved={savedJobs?.length ?? 0} skills={resume?.skills.length ?? 0}/>
          <button className="secondary account-exit" title="Sign out" aria-label="Sign out" disabled={!!busy} onClick={logout}>
            <Icon name="exit" />
          </button>
        </div>}</div>
      </header>

      {!token && <AuthScenery signup={isSignup}/>}
      {token && ["Find jobs", "My matches", "Saved jobs"].includes(page) && <ResultNavigator page={page}/>}
      {token && page === "Find jobs" && <div className="masthead">
        <div className="office-view" aria-hidden="true" />
        <h1>Explore <em>openings.</em></h1>
        <button className="hero-assistant" onClick={() => navigate("Assistant")}><Icon name="spark" /> Ask the assistant <Icon name="launch" size={15}/></button>
      </div>}
      {token && page !== "My learning" && <p className={busy ? "activity" : "notice"} role="status" aria-live="polite">{busy || notice}</p>}

      {!token ? (
        <form className="card login email-card" onSubmit={submitAuth}>
          <div className="auth-symbol">
            <Icon name={!isSignup ? "enter" : verificationEmail ? "mail" : "spark"} size={26}/>
          </div>
          {isSignup && <div className="auth-steps" aria-label="Account setup">
            <span aria-current={!verificationEmail ? "step" : undefined}>
              <i>{verificationEmail ? <Icon name="check" size={15}/> : "1"}</i> Email
            </span>
            <span aria-current={verificationEmail ? "step" : undefined}><i>2</i> Verify</span>
          </div>}
          <h1>{isSignup ? verificationEmail ? "Check your inbox" : "Create your account" : "Welcome back"}</h1>
          <p className="auth-intro">{isSignup
            ? verificationEmail
              ? <>Enter the six-digit code sent to <b>{verificationEmail}</b>. It expires in 10 minutes.</>
              : "We’ll email you a six-digit code. Enter it to verify your address and set a password."
            : "Sign in to your CareerMatchAI workspace."}</p>

          {verificationEmail ? (
            <>
              <input type="hidden" name="email" value={verificationEmail} />
              <label className="auth-input">
                Verification code
                <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
                  placeholder="000000" pattern="[0-9]{6}" maxLength={6} required />
              </label>
              <PasswordField key="new" />
              <label className="signup-notice">
                <input type="checkbox" name="signup_notice" value={noticeVersion} required />
                <span>I’m 18 or older, live in India and agree to the use of my details to run my account as described in the <a href="/privacy.html" target="_blank" rel="noopener noreferrer">privacy notice</a>. AI is optional.</span>
              </label>
            </>
          ) : (
            <>
              <EmailField signup={isSignup} />
              {isSignup && <small>For adults in India, aged 18+. We use your email for verification. <a href="/privacy.html" target="_blank" rel="noopener noreferrer">Privacy and AI</a></small>}
              {!isSignup && <PasswordField current />}
            </>
          )}
          <p className="notice" role="status" aria-live="polite">{notice}</p>
          <button type="submit" className={busy ? "auth-submit working" : "auth-submit"} disabled={!!busy}>
            {busy || (!isSignup ? "Sign in" : verificationEmail ? "Verify and create account" : "Send verification code")}
            {!busy && <Icon name="right" size={19}/>}
          </button>
          {verificationEmail && (
            <button type="button" className="auth-change" disabled={!!busy} onClick={() => {
              setVerificationEmail("")
              setNotice("Check the address. You can request another code after 60 seconds.")
            }}>Change email or request another code</button>
          )}
          <div className="auth-switch">
            {isSignup ? "Already have an account?" : "New to CareerMatchAI?"}
            <button type="button" disabled={!!busy} onClick={() => {
              setVerificationEmail("")
              setIsSignup(!isSignup)
              setNotice("")
            }}>{isSignup ? "Sign in" : "Create an account"}</button>
          </div>
        </form>
      ) : (
        <SkillGapProvider token={token} dirty={dirty}
          onBuild={job => openLearning(planId, job)}
          onResume={() => navigate("Résumé")}
          onExpired={() => signOut("Your session expired. Sign in again.")}
          onAsk={job => {
            if (!assistant.current?.prepare(job)) return false
            navigate("Assistant")
            return true
          }}>
          <div className="resume-page" hidden={page !== "Résumé"}>
            <ResumeDesk key={version} resume={resume} dirty={dirty} busy={busy}
              onEdit={() => setDirty(true)} extract={extract} save={save} />
          </div>
          <div className="assistant-pane" hidden={page !== "Assistant"}>
            <CareerAssistant ref={assistant} token={token} onOpen={openLearning}
              preferenceDraft={preferenceDraft} profileBusy={!!busy}
              onPreferencesChanged={preferencesChanged}
              showMatches={() => navigate("My matches")} />
          </div>
          {page === "My learning" && <Learning token={token} planId={planId} target={target}
            onSelect={setPlanId} onDismiss={() => setTarget(undefined)} dirty={dirty}
            onResume={() => {setTarget(undefined);navigate("Résumé")}}
            onCoach={(id, title, question) => {
              if (!assistant.current?.coach(id, title, question)) return false
              navigate("Assistant")
              return true
            }} />}
          <div hidden={page !== "Find jobs"}><EmployerJobs token={token} revision={preferenceRevision} saved={savedJobs} disabled={!!busy}
            onSave={(id, saved) => updateSavedJobs(saved ? "remove" : "save", id)} /></div>
          <div className="saved-page" hidden={page !== "Saved jobs"}>
            <SavedDesk jobs={savedJobs} busy={!!busy} update={updateSavedJobs}
              explore={() => navigate("Find jobs")} />
          </div>
          <div className="matches-page" hidden={page !== "My matches"}>
            <section className="card" aria-labelledby="matches-heading">
              <DeskBanner page="match">
                {!resume || dirty ? (
                  <button onClick={() => navigate("Résumé")} disabled={!!busy}>
                    <Icon name="file" />{resume ? "Review unsaved edits" : "Add your résumé"}<Icon name="right" />
                  </button>
                ) : matches === null ? <>
                  <button onClick={() => loadMatches()} disabled={!!busy}>
                    {busy.startsWith("Finding") ? "Finding matches…" : "Show job matches"} <Icon name="right"/>
                  </button>
                  <button className="glass-action" onClick={() => loadMatches("pending")} disabled={!!busy}>Needs your input</button>
                </> : <>
                  {matchLocation && <span><Icon name="pin" size={16}/>{matchLocation} first</span>}
                  <span><Icon name="work" size={16}/>
                    {Math.max(0,(matchCounts.active || 0) - (matchCounts.unprepared || 0) - (matchCounts.incomplete || 0)).toLocaleString()} ready for matching
                  </span>
                </>}
              </DeskBanner>
              {resume && <MatchingPreferences token={token} key={preferenceRevision} onSaved={preferencesChanged}
                onDraft={setPreferenceDraft} dirty={preferenceDraft} />}
              {!resume || dirty ? <div className="desk-panel match-note">
                <Icon name="file" size={24}/>
                {resume ? "Save your résumé to update your matches." : "Add your résumé to compare your experience with each job’s requirements."}
              </div> : matches === null ? <MatchGuide/> : <>
                <div className="desk-tools match-switch">
                  <div className="desk-tabs" role="group" aria-label="Match results">
                    <button aria-pressed={matchView === "recommended"} onClick={() => loadMatches()} disabled={!!busy}>
                      Recommended <span>{matchCounts.recommended ?? 0}</span></button>
                    <button aria-pressed={matchView === "pending"} onClick={() => loadMatches("pending")} disabled={!!busy}>
                      Needs your input <span>{matchCounts.pending ?? 0}</span></button>
                  </div>
                  <button className="quiet-action" aria-label="Refresh matches" title="Refresh matches"
                    onClick={() => loadMatches(matchView)} disabled={!!busy}><Icon name="refresh" /><span>Refresh</span></button>
                </div>
        {matches?.length === 0 && <div className="match-empty" role="status">
          <h2>{matchView === "pending" ? "No questions to review" : "No recommendations yet"}</h2>
          <details><summary>How we checked the openings</summary>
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
          </details>
          {matchView === "recommended" && !!matchCounts.pending && <p>Open “Needs your input” to review outstanding requirements.</p>}
        </div>}

        <div className="result-cards match-list">
        {matches.map((match) => (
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

            <div className="match-terms">{evidenceTerms(match).map(term =>
              <span key={term}><Icon name="check" size={14}/>{term}</span>)}</div>
            {!match.pending && (
              <div className="match-actions">
                <button type="button" className="match-bookmark"
                  disabled={!!busy || !!savedJobs?.some(job => job.id === match.job.id)}
                  onClick={() => updateSavedJobs("save", match.job.id)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z" />
                  </svg>
                  {savedJobs?.some(job => job.id === match.job.id) ? "Saved" : "Save job"}
                </button>
                <div className="match-votes" role="group"
                  aria-label={`Recommendations like ${match.job.title} at ${match.job.company}`}>
                  {([1, -1] as const).map(vote => {
                    const selected = match.feedback === vote
                    const label = vote === 1 ? "More like this" : "Less like this"
                    return (
                      <button key={vote} type="button" aria-pressed={selected} aria-label={label}
                        title={selected ? "Select again to undo" : label}
                        disabled={!!busy} onClick={() => rateJob(match.job.id, selected ? 0 : vote)}>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M7 10H3v11h4V10Zm0 0 4-5V2h1a3 3 0 0 1 3 3l-1 4h5a2 2 0 0 1 2 2.4l-1.6 8a2 2 0 0 1-2 1.6H7" />
                        </svg>
                        <span className="vote-text">{label}</span>
                      </button>
                    )
                  })}
                </div>
                {!!match.feedback && (
                  <button type="button" className="match-undo" disabled={!!busy}
                    aria-label={`Undo feedback for ${match.job.title}`}
                    onClick={() => rateJob(match.job.id, 0)}>Undo</button>
                )}
                <span className="match-feedback-status" role="status">
                  {feedbackNotice?.jobId === match.job.id && feedbackNotice.text}
                </span>
              </div>
            )}

            {match.checks.map(check => <div key={check.key} className="match-check" data-status={check.status}>
              <strong>{check.status === "satisfied" ? <><Icon name="check"/> Confirmed</> : "Do you meet this requirement?"}</strong>
              <p>{check.quote}</p>
              {check.status === "unknown" && <>
                <button disabled={!!busy} onClick={() => confirmRequirement(check.key, true)}>Yes, I meet it</button>
                <button className="secondary" disabled={!!busy} onClick={() => confirmRequirement(check.key, false)}>No</button>
              </>}
            </div>)}
            {match.evidence.length > 0 && (
              <details className="match-proof">
                <summary>How this matches your résumé</summary>
                <p>When all three categories apply, demonstrated work counts for 50%, skills for 40% and preferred qualifications for 10%. Feedback and semantic similarity can change the order without changing your score.</p>
                <dl className="match-breakdown">
                  {match.evidence.map((item, index) => (
                    <div key={index}>
                      <dt><small>{item.group}</small>{item.requirement}</dt>
                      <dd>{item.group === "Check eligibility" ? "Check with the employer. This does not affect your score."
                        : item.excerpt ? <><small>{[item.section, item.terms_found.join(", ")].filter(Boolean).join(" · ")}</small>
                          <q>{item.excerpt}</q></> : "No supporting evidence found in a single résumé entry."}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </OpeningCard>
        ))}
        </div>
              </>}
            </section>
          </div>
        </SkillGapProvider>
      )}
    </main>
  )
}
