import { useId, useState } from "react"
import Icon from "./Icon"
import ActionSheet from "./ActionSheet"
import type { ReactNode } from "react"
import { SkillGapButton } from "./SkillGap"

type Opening = {
  id: string
  title: string
  company: string
  location: string
  employment_type?: string
  work_mode?: string
  apply_url: string | null
  source?: string | null
  description?: string
  active?: boolean
  is_sample?: boolean
}

type Props = {
  job: Opening
  children?: ReactNode
  status?: ReactNode
  saved?: boolean
  disabled?: boolean
  onSave?: () => void
  pick?: () => void
  selected?: boolean
  preview?: boolean
}

const sources: Record<string,string> = {
  linkedin: "LinkedIn", naukri: "Naukri", arbeitnow: "Arbeitnow",
  ashby: "Ashby", greenhouse: "Greenhouse", lever: "Lever",
}
const useful = (text?: string) => text && !/^(see listing|unspecified|unknown|n\/a)$/i.test(text)

export default function OpeningCard({ job, children, status, saved, disabled, onSave, pick, selected, preview }: Props) {
  const [expanded, setExpanded] = useState<"inline" | "sheet" | null>(null)
  const panel = useId()
  const source = sources[job.source?.split(":")[0] ?? ""]
  const company = job.company.trim()
  const initials = company.split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()
  const color = Array.from(company).reduce((total, ch) => total + ch.charCodeAt(0), 0) % 6
  const posting = job.active !== false && job.apply_url &&
    <a href={job.apply_url} target="_blank" rel="noopener noreferrer"
      aria-label={"View posting and apply for " + job.title + " at " + company}>
      View posting <Icon name="launch" size={15}/></a>
  return (
    <article className="job-match opening-card" tabIndex={-1} aria-label={job.title + " at " + company}
      onFocus={event => { if (event.target === event.currentTarget) pick?.() }}>
      {pick && <button className="pick-job" type="button" aria-pressed={selected}
        aria-label={"Preview " + job.title + " at " + company} aria-controls="opening-preview"
        onClick={event => {
          pick()
          // Keyboard users can tab directly into the selected posting's actions.
          if (event.detail === 0) document.getElementById("opening-preview")?.focus()
        }} />}
      <div className="job-topline">
        <span className="employer-mark" data-color={color} aria-hidden="true">{initials}</span>
        <div>
          <h3>{job.title}</h3>
          <div className="employer-name">{company}{!pick && source && <small>via {source}</small>}</div>
        </div>
        {onSave && <button className="job-pin" type="button" onClick={onSave} disabled={disabled}
          aria-label={(saved ? "Unsave " : "Save ") + job.title + " at " + company}
          aria-pressed={saved} title={saved ? "Remove from saved jobs" : "Save job"}>
          <Icon name="bookmark" size={20}/>
        </button>}
      </div>
      <div className="job-facts">
        {useful(job.location) && <span><Icon name="pin" size={15}/>{job.location}</span>}
        {useful(job.employment_type) && <span><Icon name="work" size={15}/>{job.employment_type}</span>}
        {useful(job.work_mode) && <span><Icon name="office" size={15}/>{job.work_mode}</span>}
        {!pick && status}
      </div>
      {children}
      {!pick && <div className="job-tools">
        {!preview && job.description && <button type="button" className="job-more" aria-controls={panel}
          aria-expanded={!!expanded} onClick={() => setExpanded(expanded ? null : matchMedia("(max-width: 660px)").matches ? "sheet" : "inline")}>
          <span className="full-action">Description</span><span className="short-action">Details</span>
        </button>}
        {job.active !== false && !job.is_sample && <SkillGapButton job={job} />}
        {job.active === false ? (!saved && <strong className="opening-status">Closed</strong>) : posting}
      </div>}
      {preview ? <div className="job-description" tabIndex={0} role="region" aria-label="Job description">
        <h4>Job description</h4>
        {job.description?.trim() || "Visit the original posting for the full description."}
      </div> : !pick && job.description && (expanded === "sheet" ?
        <ActionSheet id={panel} title="Job description" close={() => setExpanded(null)}
          actions={<><button type="button" className="secondary" onClick={() => setExpanded(null)}>Back to list</button>{posting}</>}>
          <h3>{job.title}</h3>
          <div className="employer-name">{[company, job.location].filter(Boolean).join(" · ")}</div>
          <div className="job-description">{job.description}</div>
        </ActionSheet> :
        <div id={panel} hidden={!expanded} className="job-description">{expanded && job.description}</div>)}
    </article>
  )
}
