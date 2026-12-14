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
  active?: boolean
  is_sample?: boolean
}

export default function OpeningCard({ job, children }: { job: Opening; children?: ReactNode }) {
  const metadata = [job.location, job.employment_type, job.work_mode].filter(Boolean).join(" · ")
  return (
    <article className="job-match opening-card">
      <div className="opening-employer">
        <span aria-hidden="true">{job.company.slice(0, 1).toUpperCase()}</span>{job.company}
      </div>
      <h3>{job.title}</h3>
      {metadata && <p className="opening-meta">{metadata}</p>}
      {job.active === false ? <strong className="opening-status">Closed</strong> :
        job.apply_url && <a href={job.apply_url} target="_blank" rel="noopener noreferrer">View posting and apply</a>}
      {children}
      {job.active !== false && !job.is_sample && <SkillGapButton job={job} />}
    </article>
  )
}
