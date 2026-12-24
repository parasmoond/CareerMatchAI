import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Landing from "./Landing"
import { sessionKey } from "./session"

const path = window.location.pathname
const resetToken = path === "/reset-password"
  ? new URLSearchParams(window.location.hash.slice(1)).get("token") ?? ""
  : ""

if (path === "/reset-password" && window.location.hash) {
  window.history.replaceState(null, "", path)
}

const root = createRoot(document.getElementById("root")!)
if (path === "/" && !sessionStorage.getItem(sessionKey)) {
  document.title = "CareerMatchAI · Job search and résumé matching"
  root.render(<StrictMode><Landing /></StrictMode>)
} else {
  // Keep the signed-in workspace and its effects off the public page.
  import("./Account").then(({ default: Account }) => {
    root.render(<StrictMode><Account path={path} resetToken={resetToken} /></StrictMode>)
  })
}
