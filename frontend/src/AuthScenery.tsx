export default function AuthScenery({ signup = false }: { signup?: boolean }) {
  return <aside className="auth-scene">
    <div key={String(signup)}>
      <p>{signup ? <>One place for <em>your search.</em></> : <>Back to <em>your shortlist.</em></>}</p>
      <span>{signup
        ? "Keep the roles that catch your eye. Add a résumé when you’re ready to see how your experience matches up."
        : "Revisit saved jobs, check your matches or pick up a project where you left off."}</span>
    </div>
  </aside>
}
