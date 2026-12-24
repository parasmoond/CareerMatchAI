import { useEffect, useRef, useState } from "react"
import type { Plan } from "./roadmaps"
import TrailFireworks from "./TrailFireworks"
import { travelTime } from "./useTrailCamera"
import "./SummitCelebration.css"

function SummitMedal() {
  return <svg className="summit-medal" viewBox="0 0 300 200" aria-hidden="true">
    <defs>
      <linearGradient id="summit-gold" x2=".65" y2="1">
        <stop stopColor="#ffe591"/><stop offset=".31" stopColor="#fffbd2"/>
        <stop offset=".55" stopColor="#e89433"/><stop offset=".82" stopColor="#ffe595"/>
        <stop offset="1" stopColor="#b85a16"/>
      </linearGradient>
    </defs>
    {[1,-1].map(side=><g key={side} transform={`translate(150 92) scale(${side} 1)`}>
      <path fill="#aa3021" d="M8 47 32 105 50 86 76 89 49 31Z"/>
      <path fill="#ff783b" d="M28 50 47 88 63 87 43 42Z"/>
      <path fill="none" stroke="#efbc66" strokeWidth="2" d="M48 67Q122 41 100-39"/>
      {Array.from({length:7},(_,i)=><path key={i} fill="url(#summit-gold)"
        transform={`rotate(${i*12-16} 20 -9)`} d="M102-5Q88-18 97-37Q106-23 102-5M102-4Q106-25 123-29Q121-14 102-4"/> )}
    </g>)}
    <circle cx="150" cy="95" r="72" fill="#8b4717"/>
    <circle cx="150" cy="91" r="72" fill="url(#summit-gold)"/>
    <circle cx="150" cy="91" r="63" fill="#372030" stroke="#9f571e" strokeWidth="3"/>
    <circle cx="150" cy="91" r="57" fill="none" stroke="#fbd187" strokeDasharray="1 5" strokeWidth="3"/>
    <path fill="url(#summit-gold)" d="M104 119 135 68 145 84 164 54 199 119Z"/>
    <path fill="#fff6ca" d="M147 81 164 54 181 85 166 76 160 84 155 77Z"/>
    <path fill="#86401d" d="M151 119 165 83 169 103 188 119ZM119 119 135 83 133 105 142 119Z"/>
    <path fill="#fffddb" d="M150 0 154 20 174 24 154 28 150 48 146 28 126 24 146 20Z"/>
  </svg>
}

export default function SummitCelebration({plan,close}:{plan:Plan; close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [show,setShow] = useState(0)
  useEffect(()=>{
    const el = dialog.current!
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    const timer = window.setTimeout(()=>{
      el.showModal()
      setShow(1)
    },reduced ? 0 : travelTime)
    return ()=>{window.clearTimeout(timer); el.close()}
  },[])
  const weeks = plan.duration_weeks
  return <dialog className="summit-finale" ref={dialog} aria-labelledby="summit-title" onCancel={close}>
    {show>0 && <TrailFireworks key={show} level="summit"/>}
    <div className="summit-prize">
      <SummitMedal/>
      <div className="summit-eyebrow">Roadmap complete</div>
      <h2 id="summit-title">You reached <em>the summit.</em></h2>
      <p>{plan.title}</p>
      <div className="summit-totals">
        <span>{weeks} {weeks===1 ? "week" : "weeks"}</span>
        <span>{plan.total_tasks} of {plan.total_tasks} tasks</span>
        <span>100% complete</span>
      </div>
      <div className="summit-actions">
        <button onClick={close}>Back to my roadmap</button>
        <button onClick={()=>setShow(n=>n+1)}>Replay fireworks</button>
      </div>
    </div>
  </dialog>
}
