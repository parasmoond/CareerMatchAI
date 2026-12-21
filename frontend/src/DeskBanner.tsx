import type { ReactNode } from "react"

const headings = {
  match: ["My", "matches", "matches-heading"],
  saved: ["Saved", "jobs", "saved-jobs-heading"],
  resume: ["My", "résumé", "resume-heading"],
} as const

export default function DeskBanner({ page, children }: {
  page: keyof typeof headings
  children: ReactNode
}) {
  const [first, second, id] = headings[page]
  return <div className="desk-banner" data-scene={page}>
    <div className="desk-view" aria-hidden="true" />
    <h1 id={id}>{first} <em>{second}</em></h1>
    <div className="desk-caption">{children}</div>
  </div>
}
