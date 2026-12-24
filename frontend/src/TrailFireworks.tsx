import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"

// Mount only for a newly saved completion. Milestones add a second volley.
export default function TrailFireworks({level}: {level: "task" | "week" | "summit"}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)")
    const surface = canvas.current!
    const ctx = surface.getContext("2d")
    if (!ctx || motion.matches) return
    const w = innerWidth, h = innerHeight
    const scale = Math.min(devicePixelRatio, 1.5)
    surface.width = w * scale
    surface.height = h * scale
    ctx.scale(scale, scale)
    ctx.lineCap = "round"
    const colors = ["#ffb535", "#52e5ff", "#ff6888", "#ad89ff", "#39edb8"]
    const grand = level==="summit"
    const volleys = [
      [.18,.38,.36], [.84,.32,.63], [.36,.21,.94],
      [.68,.28,1.35], [.13,.53,1.72], [.89,.51,2.02],
      [.32,.32,2.34], [.71,.23,2.55], [.52,.24,2.81],
    ].slice(0, grand ? 9 : level==="week" ? 6 : 3)
    if (grand) {
      // Mirrored salvos along the skyline, then a synchronized golden finale.
      for (let i=0; i<12; i++) {
        const x=.065+Math.random()*.26, y=.12+Math.random()*.51
        volleys.push([x,y,3+i*.36],[1-x,y,3.09+i*.36])
      }
      for (let i=0; i<8; i++) volleys.push([.06+i*.125,.36-.22*Math.sin(i*Math.PI/7),7.38+i*.065])
    }
    const shells = volleys.map(([x,y,time],i) => {
        const radius = Math.min(w*.15,h*.21) * (grand ? 1.52 : 1) * (.8 + Math.random()*.38)
        const color = i>=33 ? "#ffd467" : colors[i%colors.length]
        const glow = ctx.createRadialGradient(0,0,0,0,0,radius)
        glow.addColorStop(0, color+"c0")
        glow.addColorStop(1, color+"00")
        const sparks = Array.from({length:84}, (_,j) => {
          const angle = j*2.4 + Math.random()*.09
          const length = radius * (j%3 ? .78+Math.random()*.24 : .23+Math.random()*.45)
          return {x:Math.cos(angle)*length, y:Math.sin(angle)*length,
            life:.72+Math.random()*.55, color:j%4 ? color : "#fff3bb"}
        })
        return {x:x*w,y:y*h,time,color,glow,sparks}
      })
    const confetti = grand ? Array.from({length:480},(_,i)=>({
      side:i%2, delay:Math.floor(i/160)*3.22 + Math.random()*.36,
      speed:.12+Math.random()*.33, lift:1.05+Math.random()*.9,
      color: i%3 ? colors[i%colors.length] : "#ffdd82",
      spin:5+Math.random()*9, ribbon:i%9===0
    })) : []
    let frame = 0
    const start = performance.now()
    const draw = (now:number) => {
      const elapsed = (now-start)/1000
      ctx.clearRect(0,0,w,h)
      for (const shell of shells) {
        const age = elapsed-shell.time
        if (age < -.34 || age > 1.28) continue
        ctx.save()
        ctx.translate(shell.x,shell.y)
        if (age < 0) {
          const y = age*age*h*3
          ctx.strokeStyle = shell.color
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(0,y)
          ctx.lineTo(0,y+16)
          ctx.stroke()
        } else {
          ctx.globalAlpha = Math.exp(-age*6)
          ctx.fillStyle = shell.glow
          ctx.fillRect(-w*.2,-h*.3,w*.4,h*.6)
          // Exponential drag slows each burst while gravity bends its trails.
          const reach = 1-Math.exp(-3.5*age)
          const past = Math.max(0,age-.065)
          const tail = 1-Math.exp(-3.5*past)
          for (const spark of shell.sparks) {
            if (age >= spark.life) continue
            const x = reach*spark.x, y = reach*spark.y+age*age*84
            ctx.globalAlpha = 1-(age/spark.life)**2
            ctx.strokeStyle = spark.color
            ctx.lineWidth = (grand ? 3.4 : 2.4)-age*1.4
            ctx.beginPath()
            ctx.moveTo(tail*spark.x,tail*spark.y+past*past*84)
            ctx.lineTo(x,y)
            ctx.stroke()
            ctx.fillStyle = "#fff9e9"
            ctx.fillRect(x-1,y-1,2,2)
          }
        }
        ctx.restore()
      }
      for (const bit of confetti) {
        const t = elapsed-bit.delay
        if (t<0 || t>3.4) continue
        const dx = bit.speed*w*(1-Math.exp(-1.8*t))
        const x = (bit.side ? w-dx : dx)+18*Math.sin(t*bit.spin)
        const y = h*(.96-bit.lift*(1-Math.exp(-2*t))+.21*t*t)
        if (y>h+30 || y < -30) continue
        ctx.save()
        ctx.translate(x,y)
        ctx.rotate(t*bit.spin*.45)
        ctx.scale(1,Math.cos(t*bit.spin))
        ctx.fillStyle=bit.color
        ctx.fillRect(-4,-2,bit.ribbon ? 27 : 9,bit.ribbon ? 3 : 6)
        ctx.restore()
      }
      if (elapsed < (grand ? 10.3 : shells[shells.length-1].time+1.3)) frame=requestAnimationFrame(draw)
    }
    function stop() {
      cancelAnimationFrame(frame)
      surface.width = 0
      motion.removeEventListener("change",stop)
    }
    frame=requestAnimationFrame(draw)
    motion.addEventListener("change",stop)
    return stop
  },[level])
  const layer = <canvas className="trail-fireworks" ref={canvas} aria-hidden="true"/>
  return level==="summit" ? layer : createPortal(layer,document.body)
}
