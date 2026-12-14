import ThemeSwitch from "./ThemeSwitch"
import { useState } from "react"
import type { FormEvent } from "react"

type Props = {
  mode: "forgot" | "reset"
  token: string
}

export default function PasswordRecovery({ mode, token }: Props) {
  const resetting = mode === "reset"
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [message, setMessage] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get("password") ?? "")

    if (resetting && password !== form.get("confirm")) {
      setMessage("The two passwords must match.")
      return
    }

    setBusy(true)
    setMessage("")
    try {
      const response = await fetch(
        resetting ? "/api/auth/reset-password" : "/api/auth/forgot-password",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            resetting ? { token, password } : { email: form.get("email") },
          ),
        },
      )
      const body = await response.json()
      if (!response.ok) {
        throw new Error(
          typeof body.detail === "string" ? body.detail : "Check your details and try again.",
        )
      }
      if (resetting) sessionStorage.removeItem("careermatchai.access_token")
      setMessage(body.detail)
      setDone(true)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <header><strong className="brand"><i aria-hidden="true" />CareerMatchAI</strong><ThemeSwitch /></header>
      <section className="card login email-card recovery-card">
        <img className="auth-emblem" src="/favicon.svg" alt="" />
        <h1>{done ? (resetting ? "Password updated" : "Check your inbox") : resetting ? "Choose a new password" : "Forgot password?"}</h1>

        {!done && (!resetting || token) && <p className="auth-intro">{resetting
          ? "Choose a new password for your CareerMatchAI account."
          : "Enter your registered email to request a password reset link."}</p>}
        {resetting && !token ? (
          <p>This link is missing its reset token. <a href="/forgot-password">Request a new link</a>.</p>
        ) : !done && (
          <form onSubmit={submit}>
            {resetting ? (
              <>
                <label>
                  New password (15–128 characters)
                  <input name="password" type="password" autoComplete="new-password"
                    minLength={15} maxLength={128} required />
                </label>
                <label>
                  Confirm new password
                  <input name="confirm" type="password" autoComplete="new-password"
                    minLength={15} maxLength={128} required />
                </label>
              </>
            ) : (
              <label>
                Registered email
                <input name="email" type="email" autoComplete="email" required />
              </label>
            )}
            <button className="auth-submit" disabled={busy} type="submit">
              {busy ? "Please wait…" : resetting ? "Update password" : "Email me a reset link"}
            </button>
          </form>
        )}

        {message && <p className="notice" role="status">{message}</p>}
        <a className="return-link" href="/">Back to sign in</a>
      </section>
    </main>
  )
}