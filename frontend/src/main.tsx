import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import PasswordRecovery from './PasswordRecovery'

import WinterCorners from "./WinterCorners"
import "./Theme.css"
import "./Surfaces.css"

const path = window.location.pathname
const resetToken = path === "/reset-password"
  ? new URLSearchParams(window.location.hash.slice(1)).get("token") ?? ""
  : ""

if (path === "/reset-password" && window.location.hash) {
  window.history.replaceState(null, "", path)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {path === "/forgot-password" || path === "/reset-password" ? (
  <PasswordRecovery
    mode={path === "/forgot-password" ? "forgot" : "reset"}
    token={resetToken}
  />
) : (
  <App />
)}
    <WinterCorners />
  </StrictMode>,
)
