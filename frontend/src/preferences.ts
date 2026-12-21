export type Preferences = {
  roles: string[]
  levels: string[]
  experience_months: Record<string, number>
  completed_degrees: Record<string, string>
  studying_degrees: Record<string, string>
  languages: Record<string, string>
  confirmations: Record<string, boolean>
}

export async function preferencesRequest(token: string, values?: Preferences): Promise<Preferences> {
  const response = await fetch("/api/profile/matching", {
    method: values ? "PUT" : "GET",
    headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
    body: values ? JSON.stringify(values) : undefined,
  })
  if (!response.ok) throw new Error(`Could not access matching preferences (HTTP ${response.status}).`)
  return response.json()
}
