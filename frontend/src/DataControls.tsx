import { useState, type FormEvent } from "react"
import Icon from "./Icon"
import { noticeVersion, sessionKey } from "./session"

import { readChoice, request, type Choice } from "./privacyApi"

type Props = { token: string; choice?: Choice; update: (value: Choice) => void }

export function AIChoice({ choice, token, update }: Props) {
  const [pending, wait] = useState(false)
  const [error, setError] = useState("")
  async function change(allowed?: boolean) {
    wait(true)
    setError("")
    try {
      if (allowed === undefined) update(await readChoice(token))
      else {
        const result = await request(token, "ai", {
          method: "PUT", body: JSON.stringify({ allowed, notice: noticeVersion }),
        })
        update(await result.json())
      }
    } catch { setError("Couldn’t confirm your AI setting. Please retry.") }
    finally { wait(false) }
  }
  return <section>
    <h3>Use Google Gemini? <small role="status">{!choice ? "Unavailable" : choice.allowed ? "Allowed" : "Off"}</small></h3>
    <p>For AI search, résumé analysis, chat and learning plans, we may send Google your search terms, PDF text including contact details, saved résumé evidence, preferences, recent messages and job details.</p>
    <p>Keyword search and saved jobs work without Gemini. Change your choice anytime in Account settings → Privacy and data. <a href="/privacy.html" target="_blank" rel="noreferrer">Read the notice</a></p>
    {choice && !choice.available && <p>AI is currently unavailable.</p>}
    <div className="privacy-actions">
      {!choice ? <button disabled={pending} onClick={()=>change()}>Retry</button> : <>
        {choice.allowed !== false && <button disabled={pending} onClick={()=>change(false)}>
          {choice.allowed ? "Turn off AI" : "Continue without AI"}</button>}
        {choice.available && !choice.allowed && <button disabled={pending} onClick={()=>change(true)}>Allow AI</button>}
      </>}
    </div>
    {error && <p role="alert">{error}</p>}
  </section>
}

export function DataControls({ close, ...props }: Props & { close: () => void }) {
  const [action, setAction] = useState<"export" | "delete">()
  const [pending, wait] = useState(false)
  const [message, report] = useState("")
  const removing = action === "delete"

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || pending) return
    const form = event.currentTarget
    const body = JSON.stringify(Object.fromEntries(new FormData(form)))
    wait(true)
    report("")
    try {
      const response = await request(props.token, action, { method: "POST", body })
      if (removing) {
        if (response.status !== 204) throw new Error("Couldn’t confirm deletion.")
        if (sessionStorage.getItem(sessionKey) === props.token) sessionStorage.removeItem(sessionKey)
        window.location.replace("/")
        return
      }
      if (!response.headers.get("content-type")?.includes("application/pdf")) throw new Error("PDF unavailable. Refresh the page and try again.")
      const link = document.createElement("a")
      link.href = URL.createObjectURL(await response.blob())
      link.download = "CareerMatchAI-Profile.pdf"
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(link.href), 30000)
      setAction(undefined)
      report("PDF download started. Keep the file private.")
    } catch (error) {
      report(error instanceof Error ? error.message : "Please retry.")
    } finally {
      form.reset()
      wait(false)
    }
  }

  return <>
    <div className="identity-cover"><h2>Privacy and data</h2>
      <button type="button" aria-label="Close privacy settings" onClick={close}><Icon name="close"/></button>
    </div>
    <div className="identity-body privacy-body">
      <AIChoice {...props}/>
      <section>
        <h3>Your account</h3>
        {!action ? <div className="privacy-actions">
          <button onClick={()=>{report("");setAction("export")}}><Icon name="file"/>Download my data (PDF)</button>
          <button className="remove-account" onClick={()=>{report("");setAction("delete")}}>Delete account</button>
        </div> : <form onSubmit={submit}>
          <p>{removing
            ? "This permanently deletes your account, résumé, profile, saved jobs, preferences, feedback and learning progress from the live database. You can’t undo it."
            : "Your PDF includes your profile, résumé, job activity and learning progress. Save it only on a trusted device."}</p>
          <label className="identity-field">Current password
            <input name="password" type="password" autoComplete="current-password" required maxLength={128}/>
          </label>
          {removing && <label className="identity-field">Type DELETE to confirm
            <input name="confirmation" required pattern="DELETE" autoComplete="off"/>
          </label>}
          <div className="privacy-actions">
            <button type="button" disabled={pending} onClick={()=>{report("");setAction(undefined)}}>Cancel</button>
            <button type="submit" disabled={pending} className={removing ? "remove-account" : ""}>
              {pending ? (removing ? "Deleting…" : "Preparing PDF…") : removing ? "Permanently delete account" : "Download PDF"}
            </button>
          </div>
        </form>}
        {message && <p role="status">{message}</p>}
      </section>
      <a href="mailto:artificialworld012@gmail.com">Contact privacy support</a>
    </div>
  </>
}
