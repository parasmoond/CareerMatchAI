import { useEffect, useMemo, useRef, useState } from "react"
import type { Task } from "./roadmaps"
import Summit from "./Summit"
import Icon from "./Icon"
import { summit, travelTime, useTrailCamera } from "./useTrailCamera"
import "./TrailMap.css"

type XY = [number, number]

// Trace the photographed switchbacks in the original image's pixel coordinates.
const width = 1619, height = 971
const start: XY = [238, 857]
const ridge: XY = [1296, 144]
function mountainRoute() {
  const points: XY[] = [start]
  const distance = [0]
  const bends = [
    [364, 826, 433, 832, 555, 818],
    [700, 805, 787, 839, 943, 805],
    [1040, 784, 1164, 767, 1214, 747],
    [1331, 704, 1302, 641, 1133, 636],
    [1040, 630, 929, 642, 849, 634],
    [734, 626, 635, 638, 575, 622],
    [473, 595, 590, 551, 854, 508],
    [966, 490, 1089, 487, 1188, 441],
    [1271, 397, 974, 404, 1108, 360],
    [1150, 346, 1222, 337, 1230, 294],
    [1236, 258, 1124, 267, 1189, 213],
    [1223, 205, 1226, 159, ...ridge],
    [1350, 134, 1323, 93, ...summit],
  ]
  for (const [a,b,c,d,e,f] of bends) {
    const [x0,y0] = points[points.length-1]
    for (let j = 1; j <= 32; j++) {
      const t = j / 32, u = 1 - t
      const x = x0*u**3 + 3*a*t*u*u + 3*c*t*t*u + e*t**3
      const y = y0*u**3 + 3*b*t*u*u + 3*d*t*t*u + f*t**3
      const [px,py] = points[points.length-1]
      distance.push(distance[distance.length-1] + Math.hypot(x-px,y-py))
      points.push([x,y])
    }
  }
  // Spread adjacent markers across the turns where the trail doubles back.
  const landmarks: Record<number, number[]> = {
    3: [.15, .57, 1],
    4: [.23, .57, .85, 1],
    7: [.13, .29, .42, .60, .76, .87, 1],
    8: [.11, .24, .36, .50, .62, .75, .87, 1],
  }
  return (size: number) => {
    let from = 0
    return Array.from({length:size},(_,i) => {
      const target = distance[distance.length-1] * (landmarks[size]?.[i] ?? (i+1)/size)
      const end = i===size-1 ? points.length-1 : distance.findIndex(d=>d>=target)
      const path = "M"+points.slice(from,end+1).map(([x,y])=>x.toFixed(1)+","+y.toFixed(1)).join("L")
      from = end
      const [x,y] = points[end]
      return { path, x, y }
    })
  }
}
const route = mountainRoute()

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
  const visible = useMemo(() => stops.slice(first, first + size), [stops, first, size])
  const stage = useTrailCamera(visible, preview)
  const paths = useMemo(()=>route(visible.length), [visible.length])
  const last = first + visible.length
  const unlocked = preview ? last : Math.min(active ?? weeks, last)
  const revealed = paths.slice(0, unlocked - first)
  const previous = useRef(current)
  const [inspected, setInspected] = useState<number>()
  const hint = inspected && visible.find(s=>s.week===inspected)
  useEffect(()=>{
    if (previous.current === current) return
    const timer = window.setTimeout(()=>{
      previous.current = current
      setPage(current)
      setInspected(undefined)
    }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : travelTime + 250)
    return ()=>window.clearTimeout(timer)
  },[current])

  function change(pass: number) {
    setPage(pass)
    setInspected(undefined)
  }

  const focus = hint || (active && stops[active-1])
  return <div className="trail-atlas" role="group" aria-label="Weekly learning trail">
    <div className="trail-sheet" key={page} data-climb={!preview}>
      <div className="trail-camera" ref={stage}>
        <Summit/>
        <svg className="trail-lines" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {revealed.map(({path},i)=><g key={i} data-reveal={i+1}>
              <path d={path} stroke="#191426" strokeOpacity=".54" strokeWidth="10"/>
              <path d={path} stroke="#fff6df" strokeWidth="6" strokeDasharray="8 16"/>
            </g>)}
            {visible.map(({fraction,week},i) => <g key={week}>
              <path stroke="var(--trail)" strokeWidth="9" className="trail-filled"
                pathLength="100" d={paths[i].path} strokeDasharray={fraction*100+" 101"} opacity={fraction && week<=unlocked ? 1 : 0}/>
              <path stroke="#fff7cc" strokeWidth="21" className="trail-light" d={paths[i].path}
                pathLength="100" strokeDasharray=".01 102" strokeDashoffset={-fraction*100}
                opacity={!preview && week===active ? 1 : 0}/>
            </g>)}
          </g>
          {unlocked===last && <g data-reveal={visible.length} className="trail-flag" transform={`translate(${summit.join(" ")}) scale(${preview ? 2.1 : 1.25})`}>
            <path d="M0 0v-54" stroke="#fff3d5" strokeWidth="2"/>
            <path d="M1-53q10-4 21 0t22 0l-6 10 6 9q-10 4-22 0t-21 0Z" fill={last===weeks ? "#ff6729" : "var(--trail)"}/>
            <path d="M2-52q12-4 21 0t20 0" fill="none" stroke="#fff9cc" strokeWidth="2" />
          </g>}
        </svg>
        {visible.map(({week,count,done,fraction},i)=>{
          if (week>unlocked) return null
          const complete = fraction===1
          const here = !preview && week===active
          const units = count===1 ? " task" : " tasks"
          const label = "Week "+week+" · "+(preview ? count+units : done+" of "+count+units+" complete")
          return <button type="button" className="trail-stop" key={week} data-reveal={i+1}
            tabIndex={preview ? 0 : -1}
            style={{left:paths[i].x/width*100+"%",top:paths[i].y/height*100+"%"}}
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
    </div>
    <div className="trail-hud">
      {preview && passes>1 && <button aria-label="Previous weeks" disabled={!page} onClick={()=>change(page-1)}><Icon name="left" /></button>}
      <span>{preview && passes>1 && !hint ? <>Weeks {first+1}–{last} of {weeks}</> :
        preview && !hint ? "Select a week to preview its tasks" :
        focus ? <>Week {focus.week} of {weeks} · {!preview && focus.done+"/"}{focus.count} {focus.count===1 ? "task" : "tasks"}</> :
          "All weeks complete"}</span>
      {preview && passes>1 && <button aria-label="Next weeks" disabled={last===weeks} onClick={()=>change(page+1)}><Icon name="right"/></button>}
    </div>
  </div>
}
