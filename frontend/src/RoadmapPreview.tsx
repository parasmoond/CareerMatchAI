import { useState } from "react"
import Icon from "./Icon"
import TrailMap from "./TrailMap"

const projects = [
  { name: "Import the sales data", detail: "Read an orders CSV with pandas. Flag missing dates and duplicate order IDs before you calculate totals." },
  { name: "Build a monthly report", detail: "Group orders by month and sum revenue. Plot the totals so a colleague can spot the busiest months." },
  { name: "Check the numbers", detail: "Run the same calculation in SQL. Investigate any differences and add a short note explaining your checks." },
]

export default function RoadmapPreview() {
  const [done, setDone] = useState<number[]>([])
  const progress = Math.round(100 * done.length / projects.length)
  return <section id="learning" className="cm-learning">
    <div className="cm-section cm-reveal">
      <div className="cm-study-copy">
        <span className="cm-label"><Icon name="book"/> My learning</span>
        <h2>Turn a skill gap <br/>into <em>a project.</em></h2>
        <p>Alex already knows how to build a sales report in SQL. Over three weeks, Alex will recreate it in Python and check that the totals agree.</p>
        <p>Check off a task to watch the route advance. Your own plan starts with a job, your skill level and the time you have each day.</p>
        <a className="cm-btn" href="/signup">Build my roadmap <Icon name="right"/></a>
      </div>
      <div className="cm-plan">
        <div className="cm-plan-image">
          <TrailMap weeks={projects.length}
            tasks={projects.map((_, i) => ({ week_number: i + 1, completed: done.includes(i) }))}
            visit={week => document.getElementById("sample-week-" + week)?.focus()} />
          <span>Example roadmap</span>
        </div>
        <div className="cm-plan-body">
          <div><h3>Python for analytics</h3><strong aria-live="polite">{progress}%</strong></div>
          <progress value={done.length} max={projects.length} aria-label="Sample roadmap progress" />
          {projects.map(({name,detail},i) => <label key={name}>
            <input id={"sample-week-" + (i + 1)} type="checkbox" checked={done.includes(i)}
              disabled={i > done.length || i < done.length - 1}
              onChange={e => setDone(e.target.checked ? [...done,i] : done.filter(n => n !== i))} />
            <span><small>Week {i + 1}</small><b>{name}</b>{detail}</span>
          </label>)}
        </div>
      </div>
    </div>
  </section>
}
