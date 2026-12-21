import { useState } from "react"
import Icon from "./Icon"

export function EmailField({ signup = false }: { signup?: boolean }) {
  return <label className="auth-input">
    Email address
    <span>
      <Icon name="mail"/>
      <input name="email" type="email" placeholder="you@example.com"
        autoComplete={signup ? "email" : "username"} required />
    </span>
  </label>
}

export function PasswordField({ current = false, confirm = false }: { current?: boolean; confirm?: boolean }) {
  const [visible, setVisible] = useState(false)
  const id = confirm ? "confirm" : "password"
  const title = current ? "Password" : confirm ? "Confirm password" : "New password"
  return <div className="auth-input">
    <div>
      <label htmlFor={id}>{title}</label>
      {current && <a className="auth-forgot" href="/forgot-password">Forgot password?</a>}
    </div>
    <span>
      <Icon name="lock"/>
      <input name={id} id={id} type={visible ? "text" : "password"}
        placeholder={current ? "Enter your password" : confirm ? "Repeat your password" : "Choose a password"}
        autoComplete={current ? "current-password" : "new-password"}
        aria-describedby={!current && !confirm ? "password-length" : undefined}
        minLength={current ? undefined : 15} maxLength={128} required />
      <button type="button" className="auth-eye" aria-label={(visible ? "Hide " : "Show ") + title.toLowerCase()}
        aria-pressed={visible} onClick={() => setVisible(!visible)}>
        <Icon name={visible ? "eye" : "hidden"}/>
      </button>
    </span>
    {!current && !confirm && <small id="password-length">Use 15–128 characters.</small>}
  </div>
}
