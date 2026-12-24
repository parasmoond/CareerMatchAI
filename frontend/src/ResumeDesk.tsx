import { useRef, useState, type FormEvent } from "react"
import DeskBanner from "./DeskBanner"
import Icon from "./Icon"

import { sections, type Resume } from "./resume"

const info = {
  skills: ["Skills", "spark", "Python\nSQL\nCustomer support"],
  education: ["Education", "study", "Degree, institution and dates"],
  experience: ["Experience", "work", "Role, employer, dates and what you achieved"],
  projects: ["Projects", "grid", "Project name, your contribution and the result"],
  certifications: ["Certifications", "award", "Certification, issuer and year"],
} as const

function ImportPdf({ busy, extract }: { busy: string, extract: (event: FormEvent<HTMLFormElement>) => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [drag, setDrag] = useState(false)
  const invalid = file && (!/\.pdf$/i.test(file.name) || !file.size || file.size > 5 * 1024 * 1024)
  return <form className="pdf-import desk-panel" onSubmit={extract}>
    <label className="pdf-drop" data-drag={drag}
      onDragOver={e => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => {
        e.preventDefault()
        setDrag(false)
        if (busy || !picker.current || !e.dataTransfer.files.length) return
        picker.current.files = e.dataTransfer.files
        setFile(picker.current.files[0])
      }}>
      <input ref={picker} name="file" type="file" accept=".pdf,application/pdf" required
        disabled={!!busy} aria-label="Choose a résumé PDF" onChange={e => setFile(e.target.files?.[0])} />
      <span className="desk-symbol"><Icon name={file ? "file" : "upload"} size={24} /></span>
      <span><b>{file ? file.name : "Drop your résumé here or browse files"}</b>
        <small>{invalid ? "Choose a nonempty PDF up to 5 MiB." : "PDF only · Up to 5 MiB and 10 pages"}</small></span>
    </label>
    <div><small>Extracting sends the PDF’s text, including contact details, to Gemini. <a href="/privacy.html" target="_blank" rel="noopener noreferrer">Privacy and AI</a></small>
      <button disabled={!!busy || !file || invalid}><Icon name="spark" size={16} />
        {busy.startsWith("Extracting") ? "Extracting…" : "Extract draft"}</button></div>
  </form>
}

type Props = {
  resume: Resume | null
  busy: string
  dirty: boolean
  onEdit: () => void
  save: (event: FormEvent<HTMLFormElement>) => void
  extract: (event: FormEvent<HTMLFormElement>) => void
}

function ResumePaper({ draft }: { draft: Resume }) {
  return <div className="resume-paper">
    <strong>{draft.full_name || "Your name"}</strong>
    {draft.email && <span>{draft.email}</span>}
    {(["skills", "experience", "projects", "education", "certifications"] as const).map(key =>
      draft[key].length > 0 && <div key={key} className="paper-section">
        <h3>{info[key][0]}</h3>
        <ul className={key === "skills" ? "paper-skills" : undefined}>
          {draft[key].map((line,i) => <li key={i}>{line}</li>)}
        </ul>
      </div>)}
    {!sections.some(key => draft[key].length) && <p>Your sections will appear here as you fill them in.</p>}
  </div>
}

function Editor({ resume, dirty, onEdit, save, busy }: Omit<Props,"extract" | "resume"> & { resume: Resume }) {
  const [draft, setDraft] = useState(resume)
  const dialog = useRef<HTMLDialogElement>(null)
  function update(event: FormEvent<HTMLFormElement>) {
    const field = event.target as HTMLInputElement | HTMLTextAreaElement
    const key = field.name
    const value = key === "full_name" || key === "email" ? field.value :
      field.value.split("\n").map(item => item.trim()).filter(Boolean)
    setDraft(current => ({ ...current, [key]: value }))
    onEdit()
  }
  return <div className="resume-layout">
    <form className="resume-editor desk-panel" id="resume-editor" onSubmit={save} onChange={update}>
      <div className="desk-heading">
        <h2>Candidate details</h2>
        <button type="button" className="quiet-action mobile-preview" onClick={() => dialog.current?.showModal()}>
          <Icon name="eye" /> Preview</button>
      </div>
      <fieldset disabled={!!busy}>
        <div className="contact-fields">
          <label>Full name<input name="full_name" defaultValue={resume.full_name ?? ""} autoComplete="name" /></label>
          <label>Contact email<input name="email" defaultValue={resume.email ?? ""} type="email" autoComplete="email"/></label>
        </div>
        {sections.map(key => <details className="edit-section" key={key} open={key === "skills"}>
          <summary><Icon name={info[key][1]} />{info[key][0]}<span>{draft[key].length || <Icon name="plus" size={14}/>}</span></summary>
          <label>Enter one item per line
            <textarea aria-label={info[key][0]} name={key} defaultValue={resume[key].join("\n")} rows={key === "skills" ? 4 : 6}
              placeholder={info[key][2]} /></label>
        </details>)}
        <div className="resume-submit">
          <small role="status">{dirty ? "Save to update your matches." : "All changes saved"}</small>
          <button disabled={!dirty}><Icon name="check"/>Save résumé</button>
        </div>
      </fieldset>
    </form>
    <aside className="resume-preview" aria-label="Live résumé preview">
      <div className="desk-heading"><h2><Icon name="eye"/> Live preview</h2>
        <button className="quiet-action" onClick={() => dialog.current?.showModal()}><Icon name="launch" size={16}/> Expand</button>
      </div>
      <div className="paper-scroll" tabIndex={0}><ResumePaper draft={draft}/></div>
    </aside>
    <dialog className="desk-dialog paper-dialog" ref={dialog} aria-label="Résumé preview"
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close() }}>
      <div className="desk-heading"><h2>Résumé preview</h2>
        <button className="quiet-action" onClick={() => dialog.current?.close()}><Icon name="close"/>Close</button></div>
      <ResumePaper draft={draft}/>
    </dialog>
  </div>
}

export default function ResumeDesk(props: Props) {
  const { resume, dirty, busy, extract } = props
  const [importing, setImporting] = useState(false)
  return <>
    <DeskBanner page="resume">
      {resume ? <>
        <span><Icon name={dirty ? "edit" : "check"} />{dirty ? "Unsaved draft" : "Saved résumé"}</span>
        {!dirty && <span><Icon name="spark" />{resume.skills.length} {resume.skills.length === 1 ? "skill" : "skills"}</span>}
      </> : "Import your PDF to personalize your matches."}
    </DeskBanner>
    {resume && <div className="desk-tools">
      <button className="quiet-action" aria-expanded={importing} disabled={!!busy}
        onClick={() => setImporting(!importing)}>
        <Icon name={importing ? "close" : "upload"} /> {importing ? "Cancel import" : "Import a new PDF"}</button>
      <button form="resume-editor" disabled={!dirty || !!busy}><Icon name="check"/>Save résumé</button>
    </div>}
    {(!resume || importing) && <ImportPdf extract={extract} busy={busy} />}
    {resume && <Editor {...props} resume={resume} />}
  </>
}
