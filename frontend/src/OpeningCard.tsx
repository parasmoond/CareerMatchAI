import { useId, useState } from "react"
import Icon from "./Icon"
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
}

const sources: Record<string,string> = {
  linkedin: "LinkedIn", naukri: "Naukri", arbeitnow: "Arbeitnow",
  ashby: "Ashby", greenhouse: "Greenhouse", lever: "Lever",
}
const useful = (text?: string) => text && !/^(see listing|unspecified|unknown|n\/a)$/i.test(text)

export default function OpeningCard({ job, children, status, saved, disabled, onSave }: Props) {
  const [expanded, setExpanded] = useState(false)
  const panel = useId()
  const source = sources[job.source?.split(":")[0] ?? ""]
  const company = job.company.trim()
  const initials = company.split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()
  const color = Array.from(company).reduce((total, ch) => total + ch.charCodeAt(0), 0) % 6
  return (
    <article className="job-match opening-card">
      <div className="job-topline">
        <span className="employer-mark" data-color={color} aria-hidden="true">{initials}</span>
        <div>
          <h3>{job.title}</h3>
          <div className="employer-name">{company}{source && <small>via {source}</small>}</div>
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
        {status}
      </div>
      {children}
      <div className="job-tools">
        {job.description && <button type="button" className="job-more" aria-controls={panel}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Description</button>}
        {job.active !== false && !job.is_sample && <SkillGapButton job={job} />}
        {job.active === false ? (!saved && <strong className="opening-status">Closed</strong>) :
          job.apply_url && <a href={job.apply_url} target="_blank" rel="noopener noreferrer"
            aria-label={"View posting and apply for " + job.title + " at " + company}>
            View posting <Icon name="launch" size={15}/></a>}
      </div>
      {job.description && <div id={panel} hidden={!expanded} className="job-description">{expanded && job.description}</div>}
    </article>
  )
}
