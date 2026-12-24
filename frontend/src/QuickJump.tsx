import { useEffect, useRef, useState } from "react"
import type { SavedOpening } from "./SavedDesk"
import { Overlay } from "./ProfileMenu"
import Icon from "./Icon"

import { workspacePages, navIcons } from "./navigation"
type Page = typeof workspacePages[number]

export default function QuickJump({saved, navigate}: {
  saved: SavedOpening[] | null; navigate:(page: Page)=>void
}) {
  const [open,setOpen] = useState(false)
  const [query,setQuery] = useState("")
  const [current,setCurrent] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  useEffect(()=>{
    function shortcut(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase()!=="k" || document.querySelector("dialog[open]")) return
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener("keydown",shortcut)
    return ()=>window.removeEventListener("keydown",shortcut)
  },[])
  function close() {setOpen(false); setQuery(""); setCurrent(0)}
  const terms = query.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").trim().split(/\s+/)
  function match(text:string) {
    const normal = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"")
    return terms.every(t=>normal.includes(t))
  }
  const pages = workspacePages.filter(match)
  const jobs = (saved ?? []).filter(job=>job.active && /^https?:\/\//i.test(job.apply_url ?? "") &&
    match([job.title,job.company,job.location].join(" "))).slice(0,8)
  const total = pages.length + jobs.length
  return <>
    <button className="jump-launch" type="button" title="Quick search" aria-label="Quick search" aria-keyshortcuts="Control+k Meta+k"
      onClick={()=>setOpen(true)}><Icon name="search" size={17}/><span>Quick search</span><kbd>Ctrl K</kbd></button>
    {open && <Overlay title="Quick search" close={close}>
      <div className="jump-head"><Icon name="search"/>
        <input type="search" aria-label="Search pages and saved jobs" placeholder="Pages & saved jobs"
          autoFocus value={query} aria-controls="jump-results"
          onChange={e=>{setQuery(e.target.value); setCurrent(0)}}
          onKeyDown={e=>{
            if (e.nativeEvent.isComposing) return
            if (e.key==="Escape") {e.preventDefault(); close(); return}
            if (!total) return
            if (e.key==="Enter") {list.current?.querySelector<HTMLElement>("[data-selected=true]")?.click(); return}
            if (e.key!=="ArrowUp" && e.key!=="ArrowDown") return
            e.preventDefault()
            const index = (current + (e.key==="ArrowDown" ? 1 : -1) + total)%total
            setCurrent(index)
            list.current?.querySelectorAll("button,a")[index]?.scrollIntoView({block:"nearest"})
          }}/>
        <button onClick={close} aria-label="Close quick search"><Icon name="close"/></button>
      </div>
      <div className="jump-results" id="jump-results" ref={list}>
        {pages.length>0 && <h3>Workspace</h3>}
        {pages.map((page,i)=><button key={page} onClick={()=>{close();navigate(page)}} data-selected={current===i}>
          <Icon name={navIcons[workspacePages.indexOf(page)]}/>{page}<Icon name="right" size={15}/>
        </button>)}
        {jobs.length>0 && <h3>Saved jobs · Open posting</h3>}
        {jobs.map((job,i)=><a key={job.id} href={job.apply_url!} target="_blank" rel="noopener noreferrer"
          data-selected={current===pages.length+i} onClick={close}>
          <Icon name="bookmark"/><span>{job.title}<small>{job.company} · {job.location}</small></span><Icon name="launch" size={15}/>
        </a>)}
        {!total && <p role="status">No matching pages or saved openings.</p>}
      </div>
    </Overlay>}
  </>
}
