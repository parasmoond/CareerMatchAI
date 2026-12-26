import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import Icon from "./Icon"
import { AIChoice, DataControls } from "./DataControls"
import { readChoice, type Choice } from "./privacyApi"

type Account = { display_name: string | null; email: string; created_at: string; photo: string | null }
type Props = {
  token: string
  resumeName?: string
  saved: number
  skills: number
  navigate: (page: "Résumé" | "Saved jobs") => void
  logout: () => void
  busy: boolean
}

export function Overlay({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return createPortal(<dialog className="account-window" ref={ref} aria-label={title}
    onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === ref.current) close() }}>
    <div>{children}</div>
  </dialog>, document.body)
}

async function accountRequest(token: string, options: RequestInit) {
  const response = await fetch("/api/profile/account", {
    ...options, cache: "no-store",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
  })
  if (!response.ok) throw new Error(response.status === 401 ? "Sign in again to update your account."
    : response.status === 422 ? "Check your display name and choose a valid photo." : "Account unavailable. Please try again.")
  const data: Account = await response.json()
  if (!data.email) throw new Error("Account details unavailable.")
  return data
}

function Portrait({ photo, name }: { photo?: string | null; name: string }) {
  const letters = name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()
  return photo ? <img alt="" src={"data:image/jpeg;base64," + photo}/> : letters || <Icon name="person"/>
}

const center = { zoom: 1, x: 0, y: 0, turns: 0 }
type Crop = typeof center
function limit(image: HTMLImageElement, crop: Crop) {
  const w = crop.turns % 2 ? image.naturalHeight : image.naturalWidth
  const h = crop.turns % 2 ? image.naturalWidth : image.naturalHeight
  const scale = crop.zoom / Math.min(w,h)
  const clamp = (offset: number, edge: number) => Math.max(-edge, Math.min(edge, offset))
  return { ...crop, x: clamp(crop.x, (w*scale-1)/2), y: clamp(crop.y, (h*scale-1)/2) }
}

function Editor({ account, update, close, privacy, ...props }: Props & {
  privacy: () => void
  account: Account; update: (value: Account) => void; close: () => void
}) {
  const [name,setName] = useState(account.display_name ?? "")
  const [image,setImage] = useState<HTMLImageElement>()
  const [removed,setRemoved] = useState(false)
  const [crop,setCrop] = useState(center)
  const [error,setError] = useState("")
  const [pending,setPending] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const changedName = name.trim() !== (account.display_name ?? "")
  const dirty = changedName || !!image || removed
  const display = name.trim() || props.resumeName || account.email.split("@")[0]

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d")
    if (!image || !ctx) return
    const side = ctx.canvas.width
    const scale = side * crop.zoom / Math.min(image.naturalWidth,image.naturalHeight)
    ctx.save()
    ctx.fillStyle = "#172039"
    ctx.fillRect(0,0,side,side)
    ctx.translate(side*(0.5+crop.x),side*(0.5+crop.y))
    ctx.rotate(crop.turns*Math.PI/2)
    ctx.scale(scale,scale)
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(image,-image.naturalWidth/2,-image.naturalHeight/2)
    ctx.restore()
  },[image,crop])

  async function choose(blob?: File) {
    if (!blob || pending) return
    if (!["image/jpeg","image/png","image/webp"].includes(blob.type) || blob.size>8*1024*1024) {
      setError("Choose a JPG, PNG or WebP file up to 8 MB.")
      return
    }
    const src = URL.createObjectURL(blob)
    setPending(true)
    try {
      const picture = new Image()
      picture.src = src
      await picture.decode()
      if (Math.min(picture.naturalWidth,picture.naturalHeight)<64 || picture.naturalWidth*picture.naturalHeight>40000000) {
        setError("Choose a photo at least 64 pixels across and under 40 megapixels.")
        return
      }
      setImage(picture)
      setCrop(center)
      setRemoved(false)
      setError("")
    } catch { setError("Couldn’t read that photo. Try another image.") }
    finally { URL.revokeObjectURL(src); setPending(false) }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!dirty || pending) return
    setPending(true)
    setError("")
    try {
      const body: {display_name?: string | null; photo?: string | null} = {}
      if (changedName) body.display_name = name.trim() || null
      if (removed) body.photo = null
      else if (image) body.photo = canvas.current!.toDataURL("image/jpeg",.94).split(",")[1]
      update(await accountRequest(props.token, {method:"PATCH", body:JSON.stringify(body)}))
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save.") }
    finally { setPending(false) }
  }

  function dismiss(action: () => void) {
    if (!pending && (!dirty || window.confirm("Discard unsaved account changes?"))) action()
  }
  function move(dx:number,dy:number) {
    if (image && !pending) setCrop(c => limit(image,{...c,x:c.x+dx,y:c.y+dy}))
  }
  const joined = new Date(account.created_at).toLocaleDateString("en",{month:"long",year:"numeric"})
  return <Overlay title="Account settings" close={()=>dismiss(close)}>
    <form onSubmit={save}>
      <div className="identity-cover"><h2>Your profile</h2>
        <button type="button" aria-label="Close profile" onClick={()=>dismiss(close)}><Icon name="close"/></button>
      </div>
      <div className="identity-body">
        <div className="identity-photo" onDragOver={e=>e.preventDefault()} onDrop={e=>{
          e.preventDefault(); void choose(e.dataTransfer.files[0])
        }}>
          <div className="portrait-ring">
            {image ? <canvas ref={canvas} width={384} height={384} tabIndex={0}
              aria-label="Drag or use arrow keys to position your photo"
              onPointerDown={e=>{drag.current={x:e.clientX,y:e.clientY}; e.currentTarget.setPointerCapture(e.pointerId)}}
              onLostPointerCapture={()=>{drag.current=null}}
              onPointerMove={e=>{
                if (!drag.current) return
                const size = e.currentTarget.clientWidth
                move((e.clientX-drag.current.x)/size,(e.clientY-drag.current.y)/size)
                drag.current={x:e.clientX,y:e.clientY}
              }}
              onKeyDown={e=>{
                if (!e.key.startsWith("Arrow")) return
                e.preventDefault()
                const dx = e.key==="ArrowRight" ? 0.03 : e.key==="ArrowLeft" ? -0.03 : 0
                const dy = e.key==="ArrowDown" ? 0.03 : e.key==="ArrowUp" ? -0.03 : 0
                move(dx,dy)
              }}/> : <Portrait photo={removed ? null : account.photo} name={display}/>}
          </div>
          <input type="file" hidden ref={file} accept="image/jpeg,image/png,image/webp" aria-label="Profile photo"
            onChange={e=>{void choose(e.target.files?.[0]); e.target.value=""}}/>
          <div>
            <div className="identity-actions">
              <button type="button" disabled={pending} onClick={()=>file.current?.click()}><Icon name="upload" size={16}/>{account.photo || image ? "Change photo" : "Upload photo"}</button>
              {(image || (account.photo && !removed)) && <button type="button" disabled={pending} onClick={()=>{
                setImage(undefined); setRemoved(!!account.photo); setError("")
              }}>Remove</button>}
              {removed && <button type="button" onClick={()=>setRemoved(false)}>Undo</button>}
            </div>
            <small>{image ? "Drag the photo to reposition it." : "JPG, PNG or WebP · Up to 8 MB"}</small>
          </div>
        </div>
        {image && <div className="photo-tools">
          <label>Zoom <input type="range" min={1} max={4} step=".01" disabled={pending} value={crop.zoom}
            onChange={e=>setCrop(limit(image,{...crop,zoom:Number(e.target.value)}))}/></label>
          <button type="button" disabled={pending} onClick={()=>setCrop({...center,turns:(crop.turns+1)%4})}>Rotate</button>
          <button type="button" disabled={pending} onClick={()=>setCrop(center)}>Reset</button>
        </div>}
        <label className="identity-field">Display name
          <input maxLength={80} disabled={pending} value={name} placeholder={display} onChange={e=>setName(e.target.value)}/>
        </label>
        <small>Your name and photo here won’t change your résumé or matches.</small>
        <div className="identity-email"><Icon name="mail"/><div>{account.email}<small>Member since {joined}</small></div></div>
        <div className="identity-links">
          {(["Résumé","Saved jobs"] as const).map((page,i)=><button type="button" key={page}
            onClick={()=>dismiss(()=>{close(); props.navigate(page)})}>
            <Icon name={i ? "bookmark":"file"}/>{page}<b>{i ? props.saved : props.skills+" skills"}</b>
          </button>)}
          <button type="button" className="open-privacy" onClick={()=>dismiss(privacy)}>
            <Icon name="lock"/>Privacy and data<b>AI permissions, download and deletion</b>
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="identity-footer">
          <button type="button" disabled={pending || props.busy} onClick={()=>dismiss(props.logout)}><Icon name="exit" size={16}/>Sign out</button>
          <button type="submit" disabled={pending || !dirty}>{pending ? "Working…" : "Save changes"}</button>
        </div>
      </div>
    </form>
  </Overlay>
}

export default function ProfileMenu(props: Props) {
  const [choice, setChoice] = useState<Choice>()
  const [privacy, setPrivacy] = useState(false)
  const [later, setLater] = useState(false)
  const [account,setAccount] = useState<Account>()
  const [open,setOpen] = useState(false)
  const [error,setError] = useState("")
  const [attempt,retry] = useState(0)
  const [saved,setSaved] = useState(false)
  const {token,resumeName} = props
  useEffect(()=>{
    const controller = new AbortController()
    readChoice(token, controller.signal).then(value=>{
      if (!controller.signal.aborted) setChoice(value)
    }).catch(()=>{ /* Account controls offer a retry. AI stays off by default. */ })
    accountRequest(token,{ signal: controller.signal }).then(setAccount).catch(err=>{
      if (!controller.signal.aborted) setError(err.message)
    })
    return ()=>controller.abort()
  },[token,attempt])
  useEffect(()=>{
    if (!saved) return
    const timer=window.setTimeout(()=>setSaved(false),3000)
    return ()=>window.clearTimeout(timer)
  },[saved])
  const name = account?.display_name || resumeName || account?.email.split("@")[0] || ""
  const close = ()=>setOpen(false)
  return <>
    <button type="button" className="profile-shortcut" title="Account settings" aria-label="Account settings" onClick={()=>setOpen(true)}>
      <span aria-hidden="true"><Portrait photo={account?.photo} name={name}/></span>
      <span>{name || "Your profile"}<small>Account settings</small></span>
    </button>
    {saved && createPortal(<div className="account-toast" role="status"><Icon name="check"/>Profile updated</div>,document.body)}
    {!open && !privacy && !later && choice?.available && choice.allowed === null &&
      <Overlay title="Optional AI features" close={()=>setLater(true)}>
        <div className="identity-body privacy-body">
          <AIChoice choice={choice} token={token} update={setChoice} />
        </div>
      </Overlay>}
    {privacy && <Overlay title="Privacy and data" close={()=>setPrivacy(false)}>
      <DataControls token={token} choice={choice} update={setChoice} close={()=>setPrivacy(false)}/>
    </Overlay>}
    {open && (account ? <Editor {...props} account={account} close={close}
      privacy={()=>{close();setPrivacy(true)}}
      update={value=>{setAccount(value); close(); setSaved(true)}}/> :
      <Overlay title="Account settings" close={close}><div className="identity-body">
        <p role="status">{error || "Loading your profile…"}</p>
        <div className="identity-footer">
          <button onClick={close}>Close</button>
          {error && <button onClick={()=>{setError(""); retry(n=>n+1)}}>Retry</button>}
          <button onClick={props.logout}>Sign out</button>
        </div>
      </div></Overlay>)}
  </>
}
