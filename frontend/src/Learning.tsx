import { useEffect, useRef, useState, type ReactNode } from "react"
import TrailFireworks from "./TrailFireworks"
import SummitCelebration from "./SummitCelebration"
import TrailMap from "./TrailMap"
import { duration, learningRequest, savePreview, type Plan, type Summary, type Task, type Progress, type Preview } from "./roadmaps"
import "./Learning.css"

function revealWeek(id: string) {
  requestAnimationFrame(() => {
    const target = document.getElementById(id)
    target?.focus({preventScroll:true})
    target?.scrollIntoView({block:"start", behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"})
  })
}

export type Target = {id: string; title: string; company: string}
type Job = Target & { location: string; preparation_status: string }
type Props = {
  token: string
  planId?: number
  target?: Target
  onSelect: (id?: number) => void
  onDismiss: () => void
  onResume: () => void
  dirty: boolean
  onCoach: (id: number, title: string, question: string) => boolean
}
const icons = {
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  plus: "M12 5v14M5 12h14",
  books: "M4 4v16M9 4v16M14 5l5 15",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  calendar: "M4 5h16v15H4zM4 10h16M8 3v4m8-4v4",
  check: "m5 12 5 5 9-10",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  chevron: "m6 9 6 6 6-6",
  compass: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M16 8l-2 6-6 2 2-6z",
  flag: "M5 21V4q4-3 7-1t7 0v10q-4 2-7 0t-7 1",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  close: "M6 6l12 12m0-12L6 18",
  spark: "M10 3q1 9 9 10-8 1-9 9-1-8-9-9 8-1 9-10M19 2v6m-3-3h6",
}

function Icon({name}: {name: keyof typeof icons}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={icons[name]}/></svg>
}
const explain = (e: unknown) => e instanceof Error ? e.message : "Something went wrong. Please try again."
const count = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s")
const top = () => window.scrollTo({top: 0, behavior: "instant"})

function Modal({name, close, children}: {name: string; close: () => void; children: ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={ref} className="learn-modal" aria-label={name} onCancel={e => {e.preventDefault(); close()}}
    onClick={e => {if (e.target === ref.current) close()}}>
    <div>
      <div className="learn-row"><h2>{name}</h2><button className="lp-quiet" onClick={close} aria-label="Close"><Icon name="close"/></button></div>
      {children}
    </div>
  </dialog>
}

function Loading({text}: {text: string}) {
  return <div className="learn-wait" role="status"><Icon name="compass"/>{text}</div>
}

function TaskBody({task}: {task: Task}) {
  return <div className="learn-body">
    <p>{task.description}</p>
    <p><strong>Learning outcome</strong> {task.learning_outcome}</p>
    {task.resources?.filter(r => /^https?:\/\//i.test(r.url)).map(r =>
      <a href={r.url} key={r.url} rel="noopener noreferrer" target="_blank">{r.title} ↗</a>)}
  </div>
}

function Requirements({plan}: {plan: Preview | Plan}) {
  const checks = plan.eligibility.filter(item => item.status !== "satisfied")
  return <>
    {!!plan.uncovered_gaps.length && <p><b>Outside this plan</b> · {plan.uncovered_gaps.join(", ")}</p>}
    {!!checks.length && <details><summary>Eligibility to review ({checks.length})</summary>
      {checks.map((item,i) => <p key={i}><b>{item.status === "unknown" ? "Unconfirmed" : "Unmet"}</b> · {item.requirement}</p>)}
    </details>}
  </>
}

function Builder({token, target, close, select, dirty, onResume}: Pick<Props,"token"|"target"|"dirty"|"onResume"> & {close: () => void; select: (id: number) => void}) {
  const [job, setJob] = useState(target)
  const [jobs, setJobs] = useState<Job[]>([])
  const [savedOnly, setSavedOnly] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [query, setQuery] = useState("")
  const [offset, setOffset] = useState(0)
  const [weeks, setWeeks] = useState("4")
  const [minutes, setMinutes] = useState("60")
  const [level, setLevel] = useState("beginner")
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState("")
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function perform(action: string, run: (signal: AbortSignal) => Promise<void>) {
    if (busy) return
    setBusy(action)
    setError("")
    const current = new AbortController()
    controller.current = current
    try { await run(current.signal) }
    catch (err) { if (!current.signal.aborted) setError(explain(err)) }
    finally { setBusy("") }
  }

  function search(start: number) {
    setSavedOnly(false)
    void perform("Finding openings…", async signal => {
      const params = new URLSearchParams({q:query.trim(),live_only:"true",offset:String(start),limit:"21"})
      const rows = await learningRequest<Job[]>(token, "/jobs?" + params, "GET", undefined, signal)
      setOffset(start)
      setJobs(rows)
      if (!rows.length) setError("No openings found. Try another title or company.")
    })
  }
  function showSaved() {
    void perform("Reading your saved jobs…", async signal => {
      const rows = await learningRequest<(Job & {active:boolean})[]>(token,"/jobs/saved/me","GET",undefined,signal)
      const live = rows.filter(j=>j.active)
      setJobs(live)
      setOffset(0)
      setSavedOnly(true)
      if (!live.length) setError("No active saved jobs yet. Search the catalogue above.")
    })
  }
  function dismiss() {
    if (busy === "Saving roadmap…") return
    if (preview || busy.startsWith("Building")) { setDiscard(!discard); return }
    close()
  }
  return <Modal name={discard ? "Leave this preview?" : preview ? "Roadmap preview" : "New roadmap"} close={dismiss}>
    {error && <p role="alert">{error}</p>}
    {discard ? <>
      <p>This plan won’t be added to My learning. You may need to generate it again.</p>
      <div className="learn-row"><button className="lp-quiet" onClick={()=>setDiscard(false)}>Go back</button>
        <button className="lp-danger" onClick={close}>Leave preview</button></div>
    </> : busy ? <Loading text={busy}/> : preview ? <>
      <div className="learn-preview">
        <span className="learn-kicker">{count(preview.duration_weeks,"week")} · {count(preview.total_tasks,"task")} · {preview.total_study_hours}h</span>
        <h3>{preview.title}</h3>
        <TrailMap preview weeks={preview.duration_weeks} tasks={preview.tasks} visit={week=>revealWeek("preview-week-"+week)}/>
        <p>{preview.description}</p>
        <Requirements plan={preview}/>
        {preview.tasks.map(t => <div key={t.week_number+"-"+t.task_order}>
          {t.task_order === 1 && <h4 id={"preview-week-"+t.week_number} tabIndex={-1}>Week {t.week_number}</h4>}
          <details><summary>{t.title} · {duration(t.estimated_minutes)}</summary><TaskBody task={t}/></details>
        </div>)}
      </div>
      <div className="learn-row learn-save">
        <button className="lp-quiet" onClick={() => {setPreview(undefined); setError("")}}>Edit settings</button>
        <button onClick={() => perform("Saving roadmap…", async () => select((await savePreview(token, preview.preview_id)).roadmap_id))}>Save roadmap <Icon name="arrow"/></button>
      </div>
    </> : !job ? <>
      <p>Choose a job with prepared requirements. We’ll compare it with your saved résumé to plan your study sessions.</p>
      <form className="learn-search" onSubmit={e => {e.preventDefault();search(0)}}>
        <input type="search" aria-label="Job title or company" maxLength={200} placeholder="Job title or company" value={query} onChange={e => {setQuery(e.target.value);setJobs([]);setSavedOnly(false);setError("")}}/>
        <button>Search</button>
      </form>
      <button className="lp-link" onClick={showSaved}><Icon name="books"/>Choose from saved jobs</button>
      {!!jobs.length && <>
        {!jobs.slice(0, savedOnly ? jobs.length : 20).some(j=>j.preparation_status==="ready") &&
          <p>None of these jobs have complete requirements yet. Try another search or check back after preparation.</p>}
        <div className="learn-options">
          {jobs.slice(0,savedOnly ? jobs.length : 20).sort((a,b) => Number(b.preparation_status==="ready")-Number(a.preparation_status==="ready")).map(j =>
            <button key={j.id} disabled={j.preparation_status!=="ready"} onClick={() => {setJob(j);setError("")}}>
              <strong>{j.title}</strong><span>{j.company} · {j.location}</span>
              <b>{j.preparation_status==="ready" ? "Ready →" : j.preparation_status==="incomplete" ? "Incomplete requirements" : "Awaiting preparation"}</b>
            </button>)}
        </div>
        {!savedOnly && (offset>0 || jobs.length>20) && <div className="learn-row"><button className="lp-quiet" disabled={!offset} onClick={() => search(offset-20)}>Previous</button>
          <button className="lp-quiet" disabled={jobs.length<=20} onClick={() => search(offset+20)}>Next</button></div>}
      </>}
    </> : <form className="learn-config" onSubmit={e => {
      e.preventDefault()
      void perform("Building your weekly plan with Gemini…", async signal => {
        const data = await learningRequest<Preview>(token, "/roadmaps/preview", "POST", {
          job_id:job.id, duration_weeks:Number(weeks), daily_minutes:Number(minutes), difficulty:level,
        },signal)
        setPreview(data)
      })
    }}>
      <div className="learn-picked"><div><b>{job.title}</b><p>{job.company}</p></div>
        <button type="button" className="lp-quiet" onClick={() => {setJob(undefined);setError("")}}>Change</button></div>
      <div className="learn-fields">
        <label>Weeks<input type="number" required min={1} max={52} value={weeks} onChange={e=>setWeeks(e.target.value)}/></label>
        <label>Minutes per day<input type="number" required min={1} max={1440} value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
      </div>
      <label>Starting level<select value={level} onChange={e=>setLevel(e.target.value)}>
        <option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option>
      </select></label>
      <p>{dirty && "You have unsaved résumé edits. "}Gemini uses skill evidence from your saved résumé and the job requirements. Review the plan before saving.</p>
      <div className="learn-row"><button type="button" className="lp-quiet" onClick={() => {close();onResume()}}>Review résumé</button>
        <button><Icon name="spark"/> Generate preview</button></div>
    </form>}
  </Modal>
}

function Library({token, close, select, selected}: {token:string;close:()=>void;select:(id:number)=>void;selected?:number}) {
  const [offset,setOffset] = useState(0)
  const {data,error} = useData<Summary[]>(token, "/roadmaps?limit=13&offset="+offset)
  return <Modal name="All roadmaps" close={close}>
    {error ? <p role="alert">{error}</p> : !data ? <Loading text="Loading roadmaps…"/> : !data.length ? <p>No saved roadmaps yet. Choose New roadmap to make your first one.</p> :
      <div className="learn-options">{data.slice(0,12).map(row=>
        <button key={row.id} aria-current={selected===row.id} onClick={() => select(row.id)}>
          <strong>{row.title}</strong>
          <span>{row.completed_tasks} of {row.total_tasks} tasks · {row.status}</span>
          <b>{row.progress_percentage}%</b>
          <progress max="100" value={row.progress_percentage} aria-label={row.title}/>
        </button>)}</div>}
    {(offset>0 || (data && data.length>12)) && <div className="learn-row"><button className="lp-quiet" disabled={!offset} onClick={()=>setOffset(offset-12)}>Previous</button>
      <button className="lp-quiet" disabled={!data || data.length<=12} onClick={()=>setOffset(offset+12)}>Next</button></div>}
  </Modal>
}

function useData<T>(token: string, path: string): {data?:T; error?:string} {
  const [result, setResult] = useState<{path:string; data?:T; error?:string}>()
  useEffect(() => {
    const abort = new AbortController()
    learningRequest<T>(token, path, "GET", undefined, abort.signal)
      .then(data => { if (!abort.signal.aborted) setResult({path,data}) })
      .catch(e => { if (!abort.signal.aborted) setResult({path,error:explain(e)}) })
    return () => abort.abort()
  }, [path,token])
  return result?.path===path ? result : {}
}

export default function Learning(props: Props) {
  const {planId,token,onSelect,onDismiss,target} = props
  const [modal,setModal] = useState<"new"|"library"|null>(target ? "new" : null)
  const [version,reload] = useState(0)
  function close() { setModal(null); onDismiss() }
  function select(id?: number) { close(); onSelect(id); reload(v=>v+1); top() }
  return <section className="learn">
    <div className="learn-row learn-title">
      <h1>My learning</h1>
      <div>
        <button className="lp-quiet" onClick={()=>setModal("library")}><Icon name="books"/>All roadmaps</button>
        <button onClick={()=>setModal("new")}><Icon name="plus"/>New roadmap</button>
      </div>
    </div>
    <LoadPlan key={version} {...props} select={select} create={()=>setModal("new")}/>
    {modal==="new" && <Builder {...props} close={close} select={select}/>}
    {modal==="library" && <Library token={token} close={close} selected={planId} select={select}/>}
  </section>
}

type LoadProps = Props & {select:(id?:number)=>void; create:()=>void}
function LoadPlan(props: LoadProps) {
  const {token,planId,onSelect,create,select} = props
  const {data,error} = useData<Plan | Summary[]>(token, planId ? "/roadmaps/"+planId : "/roadmaps?limit=1")
  useEffect(()=>{
    if (Array.isArray(data) && data.length) onSelect(data[0].id)
  },[data,onSelect])
  if (error) return <div className="learn-panel"><p role="alert">{error}</p><button onClick={()=>select()}>Reload library</button></div>
  if (Array.isArray(data) && !data.length) return <>
    <div className="learn-banner"><span className="learn-studio" aria-hidden="true"/><div>
      <span className="learn-kicker"><Icon name="compass"/>Personalized learning</span>
      <h2>Practice for a role<br/>you want.</h2>
      <p>Choose a job and tell us how much time you have. We’ll plan weekly exercises around the skills the employer asks for.</p>
      <button onClick={create}>Choose a job <Icon name="arrow"/></button>
    </div></div>
    <div className="learn-empty">{([
      ["compass","Choose your target","Find an opening with prepared requirements or start from a skill gap report."],
      ["calendar","Set your schedule","Choose your starting level, weeks and daily study time. Review each task before saving."],
      ["flag","Track your progress","Check off finished tasks. If you get stuck, ask the assistant to walk you through the task."],
    ] as const).map(([icon,title,copy])=><div className="learn-panel" key={title}><Icon name={icon}/><h3>{title}</h3><p>{copy}</p></div>)}</div>
  </>
  if (!data || Array.isArray(data)) return <Loading text="Opening your roadmap…"/>
  return <Study key={data.id} initial={data} {...props}/>
}

function Study({initial,token,onCoach,select}: LoadProps & {initial:Plan}) {
  const [plan,setPlan] = useState(initial)
  const [pending,setPending] = useState<number | "delete">()
  const [error,setError] = useState("")
  const [confirming,setConfirming] = useState(false)
  const [focus,setFocus] = useState<Task>()
  const [reward,setReward] = useState<{week:number; done:number; total:number; id:number}>()
  useEffect(()=>{
    if (!reward || plan.status==="completed") return
    const timer = window.setTimeout(()=>setReward(undefined), 4200)
    return ()=>window.clearTimeout(timer)
  },[reward,plan.status])
  function visit(week:number) {
    setOpen(expanded=>new Set(expanded).add(week))
    revealWeek("study-week-"+week)
  }
  const [open,setOpen] = useState(()=>new Set([initial.tasks.find(t=>!t.completed)?.week_number ?? 1]))
  const groups = new Map<number,Task[]>()
  for (const task of plan.tasks) {
    const group = groups.get(task.week_number) ?? []
    group.push(task)
    groups.set(task.week_number,group)
  }
  const next = plan.tasks.find(t=>!t.completed)
  const lastDone = plan.tasks.filter(t=>t.completed).at(-1)
  function blockedBy(task:Task) {
    if (task.completed) return task === lastDone ? "" : "Undo later tasks first"
    return task === next ? "" : `Finish week ${next?.week_number}, task ${next?.task_order} first`
  }
  const active = focus && plan.tasks.find(t=>t.id===focus.id)
  const remaining = plan.tasks.filter(t=>!t.completed).reduce((sum,t)=>sum+t.estimated_minutes,0)
  const finished = plan.status === "completed"
  function ask(task?: Task) {
    const question = task
      ? "Walk me through week "+task.week_number+", task "+task.task_order+" of this roadmap. Give me an exercise and a way to check my work."
      : "Review my progress on this roadmap. Which skill needs more practice, and why?"
    if (!onCoach(plan.id,plan.title,question)) setError("Your draft is unchanged. Finish it in Assistant before asking another question.")
    else setFocus(undefined)
  }
  async function toggle(task:Task) {
    if (!task.id || locked || blockedBy(task)) return
    setPending(task.id)
    setError("")
    try {
      const p = await learningRequest<Progress>(token,"/roadmaps/"+plan.id+"/tasks/"+task.id,"PATCH",{completed:!task.completed})
      const tasks = plan.tasks.map(t=>t.id===task.id ? {...t,completed:p.completed} : t)
      setPlan({...plan, tasks, completed_tasks:p.completed_tasks,progress_percentage:p.progress_percentage,status:p.roadmap_status})
      const upcoming = tasks.find(t=>!t.completed)
      const week = tasks.filter(t=>t.week_number===task.week_number)
      setReward(p.completed && p.changed !== false ? {week:task.week_number,done:week.filter(t=>t.completed).length,total:week.length,id:task.id} : undefined)
      if (upcoming && next===task) setOpen(s=>new Set(s).add(upcoming.week_number))
      setFocus(undefined)
    } catch (err) { setError(explain(err)) }
    finally { setPending(undefined) }
  }
  async function remove() {
    setPending("delete")
    setError("")
    try {
      await learningRequest(token,"/roadmaps/"+plan.id,"DELETE")
      select()
    } catch (err) { setError(explain(err)); setPending(undefined) }
  }
  const locked = !!pending || plan.status==="archived"
  const alert = error && <p role="alert">{error}</p>
  const skills = [...new Set(plan.tasks.map(t=>t.skill))]
  return <>
    <div className="trail-hero" id="study-map" tabIndex={-1}>
      <div className="trail-copy">
      <span className="learn-kicker"><Icon name={finished?"flag":"compass"}/>
        {plan.status==="active" ? plan.completed_tasks ? "In progress" : "Ready to start" : plan.status}
        {plan.company && "  /  "+plan.company}</span>
      <h2>{plan.title}</h2>
      <div className="learn-meta"><span><Icon name="calendar"/>{count(plan.duration_weeks,"week")}</span>
        <span><Icon name="clock"/>{duration(plan.daily_minutes)} / day</span><span className="learn-level">{plan.difficulty}</span></div>
      <div className="learn-progress" aria-live="polite">
        <div className="learn-row"><span>{plan.completed_tasks} of {plan.total_tasks} tasks complete</span><b>{plan.progress_percentage}%</b></div>
        <div className="learn-track"><i style={{width:plan.progress_percentage+"%"}}/></div>
      </div>
      {next && <button className="trail-continue" disabled={locked} onClick={()=>{setError("");setFocus(next)}}>
        {plan.completed_tasks ? "Continue week " : "Start week "}{next.week_number} <Icon name="arrow"/>
      </button>}
      {finished && <div className="trail-finish"><Icon name="flag"/> Summit reached</div>}
      </div>
      <TrailMap weeks={plan.duration_weeks} tasks={plan.tasks} visit={visit}/>
    </div>
    {reward && finished && <SummitCelebration plan={plan} close={()=>setReward(undefined)}/>}
    {reward && !finished && <TrailFireworks key={reward.id} level={reward.done===reward.total ? "week" : "task"}/>}
    {reward && !finished && !active && <div className="trail-reward" key={"reward-"+reward.id} role="status">
      <span aria-hidden="true">
        <svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="19" pathLength="100"
          strokeDasharray={reward.done/reward.total*100+" 100"}/></svg>
        <Icon name={reward.done===reward.total?"flag":"check"}/>
      </span>
      <div><b>{reward.done===reward.total ? "Week "+reward.week+" complete!" : "Task complete!"}</b>
        <div>{reward.done===reward.total && next ?
          "Week "+next.week_number+" unlocked" : "Week "+reward.week+" · "+reward.done+" of "+reward.total+" tasks"}</div>
      </div>
      <button aria-label="Dismiss progress" onClick={()=>setReward(undefined)}><Icon name="close"/></button>
    </div>}
    {error && !active && !confirming && <div className="learn-warning">{alert}<button className="lp-quiet" onClick={()=>setError("")}>Dismiss</button></div>}
    <div className="learn-grid">
      <div className="learn-weeks">
        <div className="learn-row"><h2>Weekly plan</h2>
          <button className="lp-link" onClick={()=>setOpen(open.size===groups.size ? new Set() : new Set(groups.keys()))}>
            {open.size===groups.size?"Collapse all":"Expand all"}</button></div>
        {[...groups].map(([week,tasks])=>{
          const done = tasks.filter(t=>t.completed).length
          const complete = done===tasks.length
          const current = next?.week_number===week
          return <section className="learn-week" key={week} data-current={current}>
            <button id={"study-week-"+week} className="learn-week-toggle" aria-expanded={open.has(week)} onClick={()=>{
              const expanded = new Set(open)
              if (!expanded.delete(week)) expanded.add(week)
              setOpen(expanded)
            }}>
              <span className="learn-week-num" data-complete={complete}>
                <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20" pathLength="100" strokeDasharray={done/tasks.length*100+" 100"}/></svg>
                {complete?<Icon name="check"/>:String(week).padStart(2,"0")}</span>
              <span><b>Week {week} {current && <em>Current</em>}</b>
                <small>{[...new Set(tasks.map(t=>t.skill))].join(" · ")}</small></span>
              <span className="learn-count">{done}/{tasks.length}</span><Icon name="chevron"/>
            </button>
            {open.has(week) && <div className="learn-items">{tasks.map(t=>
              <div className="learn-task" data-done={t.completed} key={t.id}>
                <button role="checkbox" aria-checked={!!t.completed} aria-label={t.title} className="learn-check"
                  disabled={locked || !!blockedBy(t)} title={blockedBy(t)} onClick={()=>toggle(t)}>
                  {pending===t.id ? "…" : t.completed ? <Icon name="check"/> : blockedBy(t) && <Icon name="lock"/>}
                </button>
                <button className="learn-task-name" onClick={()=>{setError("");setFocus(t)}}>
                  <span><b>{t.title}</b><small>{t.task_type} · {duration(t.estimated_minutes)}</small></span>
                  <Icon name="chevron"/>
                </button>
              </div>
            )}</div>}
          </section>
        })}
      </div>
      <aside className="learn-side">
        <div className="learn-panel learn-next">
          <div className="learn-kicker"><Icon name="flag"/>{finished ? "Roadmap complete" : "Current task"}</div>
          <h3>{next ? next.title : "All tasks complete."}</h3>
          {next ? <>
            <p>Week {next.week_number} · {next.task_type} · {duration(next.estimated_minutes)}</p>
            <button onClick={()=>{setError("");setFocus(next)}}>Open task <Icon name="arrow"/></button>
          </> : <p>All {plan.total_tasks} tasks are checked off. Ask your assistant how to demonstrate what you learned.</p>}
          <button className="lp-coach gap-ask" onClick={()=>ask(next)}><Icon name="spark"/>Ask the assistant</button>
        </div>
        <div className="learn-panel">
          <div className="learn-kicker"><Icon name="clock"/>Study time</div>
          <h3>{remaining ? duration(remaining)+" remaining" : "All sessions complete"}</h3>
          <p>{plan.total_study_hours}h estimated across {count(plan.total_tasks,"task")}</p>
          <div className="learn-tags">{skills.map(s=><span key={s}>{s}</span>)}</div>
        </div>
        <div className="learn-panel">
          <div className="learn-kicker"><Icon name="compass"/>Target role</div>
          <h3>{plan.target_role}</h3><p>{plan.description}</p>
          <Requirements plan={plan}/>
        </div>
        <button disabled={!!pending} className="lp-link" onClick={()=>{setError("");setConfirming(true)}}><Icon name="trash"/> Delete roadmap</button>
      </aside>
    </div>
    {active && <Modal name={"Week "+active.week_number+" · Task "+active.task_order} close={()=>setFocus(undefined)}>
      <div className="learn-preview">
        <span className="learn-kicker">{active.skill} · {active.task_type} · {duration(active.estimated_minutes)}</span>
        <h3>{active.title}</h3>
        <TaskBody task={active}/>
        {alert}
      </div>
      <div className="learn-row learn-save">
        <button className="lp-quiet" disabled={!!pending} onClick={()=>ask(active)}><Icon name="spark"/>Ask for help</button>
        <button disabled={locked || !!blockedBy(active)} onClick={()=>toggle(active)}>
          <Icon name={blockedBy(active)?"lock":"check"}/>{blockedBy(active) || (pending?"Saving…":active.completed?"Undo completion":"Mark complete")}
        </button>
      </div>
    </Modal>}
    {confirming && <Modal name="Delete roadmap?" close={()=>{if(!pending)setConfirming(false)}}>
      <p>“{plan.title}” and all its tasks and progress will be permanently deleted.</p>
      {alert}
      <div className="learn-row"><button className="lp-quiet" disabled={!!pending} onClick={()=>setConfirming(false)}>Cancel</button>
        <button className="lp-danger" disabled={!!pending} onClick={remove}>{pending?"Deleting…":"Delete permanently"}</button></div>
    </Modal>}
  </>
}
