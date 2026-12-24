import { jobLocationHeaders } from "./session"

export type ChatPreview = {
  preview_id: string
  title: string
  duration_weeks: number
  total_tasks: number
  total_study_hours: number
}

export type Task = {
  id?: number
  completed?: boolean
  week_number: number
  task_order: number
  title: string
  skill: string
  description: string
  task_type: string
  estimated_minutes: number
  learning_outcome: string
  resources: { title: string; url: string }[]
}

export type Summary = Omit<ChatPreview, "preview_id"> & {
  id: number
  target_role: string
  difficulty: string
  daily_minutes: number
  status: string
  completed_tasks: number
  progress_percentage: number
}

type Contents = {
  company: string | null
  description: string
  uncovered_gaps: string[]
  tasks: Task[]
  eligibility: {requirement: string; status: string}[]
}
export type Plan = Summary & Contents
export type Preview = ChatPreview & Contents & {expires_at: string}
export type Progress = {
  task_id: number
  changed: boolean
  completed: boolean
  completed_tasks: number
  total_tasks: number
  progress_percentage: number
  roadmap_status: string
}

export async function learningRequest<T>(token: string, path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch("/api" + path, {
    method, signal, headers: { ...jobLocationHeaders(path), Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    if (res.status === 401) throw Error("Your session expired. Sign in again to continue.")
    if (res.status === 410) throw Error("This preview expired. Generate a new one to continue.")
    throw Error(typeof data?.detail === "string" ? data.detail : "Couldn’t load learning data (" + res.status + "). Try again.")
  }
  return res.status === 204 ? undefined as T : res.json()
}

export function savePreview(token: string, preview_id: string) {
  return learningRequest<{roadmap_id: number}>(token, "/roadmaps", "POST", {preview_id})
}

export function duration(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h && h + "h", m && m + "m"].filter(Boolean).join(" ") || "0m"
}
