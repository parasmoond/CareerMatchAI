export default function AuthScenery({ signup = false }: { signup?: boolean }) {
  return <aside className="auth-scene">
    <div key={String(signup)}>
      <p>{signup ? <>Find work <em>that fits you.</em></> : <>Your next role, <em>within reach.</em></>}</p>
      <span>{signup
        ? "Compare jobs with your résumé, see where you stand and build a plan to close the gaps."
        : "Pick up where you left off with your matches, saved jobs and learning plans."}</span>
    </div>
  </aside>
}
