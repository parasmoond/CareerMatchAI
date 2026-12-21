import { useEffect, useState } from "react"
import type { FormEvent } from "react"

import { preferencesRequest, type Preferences } from "./preferences"
import Icon from "./Icon"

const factFields = [
  ["experience_months", "Professional experience in months", "any=12, backend=6"],
  ["completed_degrees", "Highest completed degree by field", "computer science=bachelor"],
  ["studying_degrees", "Degree currently pursued by field", "computer science=master"],
  ["languages", "Confirmed languages and proficiency", "French=B2, English=fluent"],
] as const

export default function MatchingPreferences({token, onSaved, onDraft, dirty}: {
  token: string; onSaved: () => void; onDraft: (dirty:boolean) => void; dirty:boolean
}) {
  const [location, setLocation] = useState<string>()
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let current = true
    fetch("/api/assistant/preferences", {headers:{Authorization:"Bearer "+token}})
      .then(async response => {
        if (!response.ok) return
        const data = await response.json()
        if (current) setLocation(data.preferred_location || "Any location")
      }).catch(()=>{ if (current) setLocation(undefined) })
    preferencesRequest(token).then(value => { if (current) setPrefs(value) })
      .catch(error => { if (current) setMessage(error.message) })
    return () => { current = false }
  }, [token])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!prefs) return
    const data = new FormData(event.currentTarget)
    const list = (name: string) => String(data.get(name) ?? "").split(",").map(s => s.trim()).filter(Boolean)
    setSaving(true)
    try {
      const updated = await preferencesRequest(token)
      if (JSON.stringify(updated.roles) !== JSON.stringify(prefs.roles) ||
          JSON.stringify(updated.levels) !== JSON.stringify(prefs.levels)) {
        throw new Error("Matching preferences changed elsewhere. Reload the page before editing.")
      }
      if (data.has("resetAnswers")) updated.confirmations = {}
      updated.roles = list("roles")
      if (!updated.roles.length) throw new Error("Enter at least one target role.")
      updated.levels = data.getAll("level").map(String)
      for (const [field] of factFields) {
        const pairs = list(field).map(item => {
          const [key, value, extra] = item.split("=").map(s => s.trim())
          if (!key || !value || extra !== undefined) throw new Error("Use subject=value for each fact.")
          if (field === "experience_months" && !/^\d+$/.test(value)) throw new Error("Use whole months.")
          return [key, field === "experience_months" ? Number(value) : value]
        })
        updated[field] = Object.fromEntries(pairs)
      }
      setPrefs(await preferencesRequest(token, updated))
      onSaved()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save preferences.")
    } finally {
      setSaving(false)
    }
  }

  return <details className="card preferences-panel"><summary>
    <Icon name="sliders" /> Matching preferences
    {dirty ? <span>Unsaved edits</span> : <span>{[prefs?.roles.join(", "), location].filter(Boolean).join(" · ")}</span>}
  </summary>
    {prefs && <form onSubmit={save} onChange={()=>onDraft(true)}
      onReset={()=>{onDraft(false);setMessage("")}}>
      <label>Target roles (comma separated)<input name="roles" defaultValue={prefs.roles.join(", ")} placeholder="backend, software engineering" required /></label>
      <fieldset><legend>Acceptable levels (empty allows any)</legend>
        {["intern","entry","mid","senior","lead"].map(level =>
          <label key={level}><span><input style={{width:"auto"}} type="checkbox" name="level" value={level}
            defaultChecked={prefs.levels.includes(level)} /> {level}</span></label>)}
      </fieldset>
      <small>Eligibility · Use confirmed facts only. For experience, “any” is your total without overlapping months. Leave unknown facts blank.</small>
      {factFields.map(([field,label,example]) => <label key={field}>{label}
        <input name={field} placeholder={example} defaultValue={Object.entries(prefs[field]).map(([k,v]) => k+"="+v).join(", ")} />
      </label>)}
      <button disabled={saving}>Save matching preferences</button>
      {dirty && <button type="reset" disabled={saving} className="secondary">Discard edits</button>}
      <label>
        <span><input style={{width:"auto"}} type="checkbox" name="resetAnswers" /> Clear saved job-specific answers when saving</span>
      </label>
    </form>}
    <p role="status">{message}</p>
  </details>
}
