export const sessionKey = "careermatchai.access_token"
export const noticeVersion = "IN-2026-12-26"

// Only job-list requests need a country hint. No coordinates or IP lookup.
export function jobLocationHeaders(path: string): Record<string, string> {
  if (!path.startsWith("/jobs") && path !== "/assistant/chat" && path !== "/assistant/search") return {}
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return zone ? { "X-Time-Zone": zone } : {}
}
