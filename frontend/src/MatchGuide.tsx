import Icon from "./Icon"

const weights = [
  ["work", "Experience & projects", "Work you’ve done that demonstrates the role’s requirements.", 50],
  ["spark", "Skills", "Skills from your résumé that the employer is looking for.", 40],
  ["award", "Preferred qualifications", "Additional experience or credentials the employer values.", 10],
] as const

export default function MatchGuide() {
  return <div className="desk-panel match-guide">
    <div className="guide-copy">
      <h2>How your score works</h2>
      <p>Each opening is checked for eligibility first. These weights apply when the job lists all three categories.</p>
      <div className="weight-chart" aria-hidden="true">
        <svg viewBox="0 0 160 160">
          {weights.map(([icon,,,weight], i) => <circle key={icon} className={"band-" + i}
            cx="80" cy="80" r="66" fill="none" pathLength="100" strokeWidth="16"
            strokeDasharray={`${weight - 1.5} 100`} strokeDashoffset={-[.75,50.75,90.75][i]}
            transform="rotate(-90 80 80)"/>)}
        </svg>
        <Icon name="match" size={46}/>
      </div>
    </div>
    <div className="weight-list">{weights.map(([icon,title,caption,weight], i) =>
      <div key={icon} className={"band-"+i}>
        <span className="desk-symbol"><Icon name={icon} size={21}/></span>
        <div><b>{title}</b><small>{caption}</small></div>
        <strong>{weight}<small>%</small></strong>
      </div>)}</div>
  </div>
}
