import App from "./App"
import PasswordRecovery from "./PasswordRecovery"
import WinterCorners from "./WinterCorners"
import "./Theme.css"
import "./Surfaces.css"
import "./Product.css"
import "./Catalogue.css"
import "./Desk.css"
import "./Dusk.css"
import "./Identity.css"
import "./Studio.css"
import "./WorkspaceBrowse.css"
import "./Compact.css"

export default function Account({ path, resetToken }: { path: string; resetToken: string }) {
  return <>
    {path === "/forgot-password" || path === "/reset-password" ? (
      <PasswordRecovery mode={path === "/forgot-password" ? "forgot" : "reset"} token={resetToken} />
    ) : <App />}
    <WinterCorners />
  </>
}
