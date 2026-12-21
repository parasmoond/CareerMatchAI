export const sections = ["skills", "education", "projects", "experience", "certifications"] as const
type Section = typeof sections[number]
export type Resume = { full_name: string | null, email: string | null } & Record<Section, string[]>
