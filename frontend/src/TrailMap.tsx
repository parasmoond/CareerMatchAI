import { useEffect, useMemo, useRef, useState } from "react"
import type { Task } from "./roadmaps"
import Summit from "./Summit"
import Icon from "./Icon"
import "./TrailMap.css"

type XY = [number, number]

// Sample the switchbacks by distance, so a bend never packs the buttons together.
function mountainRoute() {
  const points: XY[] = [[78, 290]]
  const distance = [0]
  const bends = [
    [168,238, 337,309, 401,252],
    [465,195, 181,223, 211,165],
    [236,116, 339,187, 418,62],
  ]
  for (const [a,b,c,d,e,f] of bends) {
    const [x0,y0] = points[points.length-1]
    for (let j = 1; j <= 80; j++) {
      const t = j / 80, u = 1 - t
      const x = x0*u**3 + 3*a*t*u*u + 3*c*t*t*u + e*t**3
      const y = y0*u**3 + 3*b*t*u*u + 3*d*t*t*u + f*t**3
      const [px,py] = points[points.length-1]
      distance.push(distance[distance.length-1] + Math.hypot(x-px,y-py))
      points.push([x,y])
    }
  }
  return (size: number) => {
    let from = 0
    return Array.from({length:size},(_,i) => {
      const target = distance[distance.length-1]*(i+1)/size
      const end = i===size-1 ? points.length-1 : distance.findIndex(d=>d>=target)
      const path = "M"+points.slice(from,end+1).map(([x,y])=>x.toFixed(1)+","+y.toFixed(1)).join("L")
      from = end
      return { path, x:points[end][0], y:points[end][1] }
    })
  }
}
const route = mountainRoute()

function SummitSparks() {
  return <g fill="#ffed9a" opacity="1">
    {[[322,64],[487,73],[375,36]].map(([x,y]) =>
      <g className="trail-sparks" key={x} opacity="0" style={{transformOrigin:x+"px "+y+"px"}}>
        {Array.from({length:14}, (_,i) =>
          <g key={i} transform={"translate("+x+" "+y+") rotate("+i*360/14+")"}>
            <path d="M0 16v12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            <circle cy={34+i%3*4} r="2.4"/>
          </g>)}
      </g>)}
  </g>
}

type Props = { weeks: number; tasks: Pick<Task, "week_number" | "completed">[]; visit: (week: number) => void; preview?: boolean }

export default function TrailMap({weeks, tasks, visit, preview}: Props) {
  const stops = useMemo(() => {
    const list = Array.from({length:weeks}, (_,i) => ({week:i+1, done:0, count:0}))
    for (const task of tasks) {
      const stop = list[task.week_number-1]
      if (!stop) continue
      stop.count++
      if (task.completed) stop.done++
    }
    return list.map(stop => ({...stop, fraction:stop.count ? stop.done/stop.count : 0}))
  }, [weeks, tasks])
  const active = stops.find(s=>s.fraction < 1)?.week
  const size = Math.ceil(weeks/Math.ceil(weeks/8))
  const passes = Math.ceil(weeks/size)
  const current = Math.floor(((active ?? weeks)-1)/size)
  const [page, setPage] = useState(current)
  const first = page*size
  const visible = stops.slice(first, first+size)
  const paths = useMemo(()=>route(visible.length), [visible.length])
  const last = first + visible.length
  const previous = useRef(current)
  const [inspected, setInspected] = useState<number>()
  const hint = inspected && visible.find(s=>s.week===inspected)
  useEffect(()=>{
    if (previous.current === current) return
    const timer = window.setTimeout(()=>{
      previous.current = current
      setPage(current)
      setInspected(undefined)
    }, 1350)
    return ()=>window.clearTimeout(timer)
  },[current])

  function change(pass: number) {
    setPage(pass)
    setInspected(undefined)
  }

  const focus = hint || (active && stops[active-1])
  return <div className="trail-atlas" role="group" aria-label="Weekly learning trail">
    <div className="trail-sheet" key={page} data-pass={page%3}>
      <Summit/>
      <svg className="trail-lines" viewBox="0 0 560 340" preserveAspectRatio="none" aria-hidden="true">
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={paths.map(p=>p.path).join(" ")} stroke="#061728" strokeOpacity=".46" strokeWidth="13"/>
          <path d={paths.map(p=>p.path).join(" ")} stroke="#f8dfac" strokeOpacity=".42" strokeWidth="8"/>
          {visible.map(({fraction,week},i) => <g key={week}>
            <path stroke="#fff7da" opacity=".94" strokeWidth="3.5" strokeDasharray="2 9" d={paths[i].path}/>
            <path stroke="var(--trail)" strokeWidth="5.5" className="trail-filled"
              pathLength="100" d={paths[i].path} strokeDasharray={fraction*100+" 101"} opacity={fraction ? 1 : 0}/>
            <path stroke="#fff6a4" strokeWidth="10" className="trail-light" d={paths[i].path}
              pathLength="100" strokeDasharray=".01 102" strokeDashoffset={-fraction*100}
              opacity={!preview && (week===active || (fraction>0 && fraction<1)) ? 1 : 0}/>
          </g>)}
        </g>
        {!active && last===weeks && <SummitSparks/>}
        <g className="trail-flag" transform="translate(418 62)">
          <path d="M0 0v-54" stroke="#102937" strokeWidth="3"/>
          <path d="M1-53q10-4 21 0t22 0l-6 10 6 9q-10 4-22 0t-21 0Z" fill={last===weeks ? "#ffbe50" : "var(--trail)"}/>
          <path d="M2-52q12-4 21 0t20 0" fill="none" stroke="#fff9cc" strokeWidth="2" />
        </g>
      </svg>
      {visible.map(({week,count,done,fraction},i)=>{
        const complete = fraction===1
        const here = !preview && week===active
        const units = count===1 ? " task" : " tasks"
        const label = "Week "+week+" · "+(preview ? count+units : done+" of "+count+units+" complete")
        return <button type="button" className="trail-stop" key={week}
          style={{left:paths[i].x/560*100+"%",top:paths[i].y/340*100+"%"}}
          aria-label={label} aria-current={here ? "step" : undefined}
          data-complete={complete} disabled={!count}
          onFocus={()=>setInspected(week)} onBlur={()=>setInspected(undefined)}
          onMouseEnter={()=>setInspected(week)} onMouseLeave={()=>setInspected(undefined)}
          onClick={()=>visit(week)}>
          <span className="trail-medal">
            <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20" pathLength="100"
              strokeDasharray={fraction*100+" 100"}/></svg>
            {week}
            {complete && <i><Icon name="check" size={13}/></i>}
          </span>
          {complete && <span className="trail-burst" aria-hidden="true"/>}
        </button>
      })}
    </div>
    <div className="trail-hud">
      {passes>1 && <button aria-label="Previous weeks" disabled={!page} onClick={()=>change(page-1)}><Icon name="left" /></button>}
      <span>{passes>1 && !hint ? <>Weeks {first+1}–{last} of {weeks}</> :
        preview && !hint ? "Select a week to preview its tasks" :
        focus ? <>Week {focus.week} of {weeks} · {!preview && focus.done+"/"}{focus.count} {focus.count===1 ? "task" : "tasks"}</> :
          "All weeks complete"}</span>
      {passes>1 && <button aria-label="Next weeks" disabled={last===weeks} onClick={()=>change(page+1)}><Icon name="right"/></button>}
      {page!==current && <button onClick={()=>change(current)}>{active ? "Current" : "Finish"}</button>}
    </div>
  </div>
}
