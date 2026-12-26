export type Choice = { allowed: boolean | null; available: boolean }

export async function request(token: string, action: string, options: RequestInit) {
  const result = await fetch("/api/profile/privacy/" + action, {
    ...options, cache: "no-store", redirect: "error",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
  })
  if (!result.ok) throw new Error(result.status === 403 ? "Check your current password."
    : result.status === 401 ? "Your session expired. Sign in again."
    : result.status === 429 ? "Too many attempts. Wait a minute and try again."
    : "Request failed. Try again or contact privacy support.")
  return result
}

export async function readChoice(token: string, signal?: AbortSignal): Promise<Choice> {
  return (await request(token, "ai", { signal })).json()
}
