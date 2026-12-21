import Icon from "./Icon"
import { useState } from "react"
import { setSnowSound, snowSoundEnabled } from "./snowSound"

export default function ThemeSwitch() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "light")
  const [sound, setSound] = useState(snowSoundEnabled)

  function changeTheme(next: string) {
    const root = document.documentElement
    root.dataset.theme = next
    setTheme(next)
    try { localStorage.setItem("careermatchai.theme", next) } catch { /* Session still uses the selected theme. */ }
    document.querySelector(".theme-aurora")?.remove()
    if (next === "dark" && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const glow = document.createElement("div")
      glow.className = "theme-aurora"
      glow.setAttribute("aria-hidden", "true")
      glow.inert = true
      document.body.append(glow)
      window.setTimeout(() => glow.remove(), 3000)
    }
  }

  const selector = (
    <label className="appearance"><Icon name={theme === "winter" ? "winter" : theme === "dark" ? "moon" : "sun"} />
    <select className="appearance-select" aria-label="Appearance" title="Choose appearance"
      value={theme} onChange={event => changeTheme(event.target.value)}>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
      <option value="winter">Winter</option>
    </select></label>
  )
  if (theme !== "winter") return selector
  return <div className="winter-controls">
    {selector}
    <button type="button" className="snow-sound" aria-label="Snow sounds" aria-pressed={sound}
      title={sound ? "Mute snow sounds" : "Enable snow sounds"}
      onClick={() => { setSnowSound(!sound); setSound(!sound) }}>
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 9h4l5-4v14l-5-4H3z" />
        <path d={sound ? "M15.5 9a4.5 4.5 0 0 1 0 6M18.5 6a8.5 8.5 0 0 1 0 12" : "m16 10 5 5m0-5-5 5"} />
      </svg>
    </button>
  </div>
}
