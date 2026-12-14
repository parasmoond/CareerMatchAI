import { useId } from "react"

// Layered alpine panorama. The same contours are lit differently in each theme.
export default function Summit({progress=0}: {progress?: number}) {
  const id = useId()
  const route = "M354 308C363 269 496 275 481 241S357 228 399 187S518 159 493 119Q481 96 497 65"
  const paint = (name: string) => "url(#" + id + name + ")"
  return <svg className="learn-summit" aria-hidden="true" viewBox="0 0 700 300" preserveAspectRatio="xMaxYMid slice">
    <defs>
      <linearGradient id={id+"sky"} x2="0" y2="1">
        <stop stopColor="var(--sky)" />
        <stop offset=".55" stopColor="var(--light)" />
      </linearGradient>
      <linearGradient id={id+"peak"} x2=".2" y2="1">
        <stop stopColor="var(--rock)" />
        <stop offset="1" stopColor="var(--far)" />
      </linearGradient>
      <linearGradient id={id+"valley"} x2=".3" y2="1">
        <stop stopColor="var(--ridge)" />
        <stop offset="1" stopColor="var(--base)" />
      </linearGradient>
      <path id={id+"fir"} d="M0 0l-4 13 2-1-5 11 3-1-6 11 5-2-7 12H12L5 31l5 2-6-11 3 1-5-11 2 1Z"/>
    </defs>
    <path fill={paint("sky")} d="M0 0h700v300H0z"/>
    <g fill="var(--sun)">
      <circle cx="369" cy="99" r="91" opacity=".09"/>
      <circle cx="369" cy="99" r="61" opacity=".17"/>
      <circle cx="369" cy="99" r="39"/>
      <g opacity=".54" className="learn-cloud">
        <path d="M168 102l86-6 30 2 36-5 59 7-124 3zM545 44l56-3 32-5 56 6zM323 117l75-6 24 1 62 6z"/>
      </g>
    </g>
    <g fill="none" stroke="var(--sun)" opacity=".55">
      <path d="M286 76q6-1 10 4 2-5 10-7m-1-11q4 0 7 3 2-4 7-5m-49 27q4-1 7 2 3-4 7-4"/>
    </g>
    <path fill="var(--far)" d="M0 84l121 34 44-10 39 16 58-20 45 29 26-5 55 17 103-26 74 1 55-34 11 4 36-26 33 19v217H0Z"/>
    <path fill={paint("peak")} d="M42 156l104-31 80 32 46-17 39 23 53-22 28 2 26-22 16-4 23-25 13-2 27-26 13 9 14 19 13 5 32 31 26 17 50-29 55-10v191H0z"/>
    <path fill="var(--glacier)" opacity=".93" d="M364 141l28 2 26-22 16-4 23-25 13-2 27-26 13 9 14 19 13 5 32 31-38-24-15-3 12 23-27-31 3 20-9-8-18 17 10-24-26 17 13-18-23 5-17 22-19 6-16 18Z"/>
    <path fill="var(--rock)" d="M497 64l-8 28-40 35 15-19-54 44-36 8-33 29 77-22 58-44 17-9 11-16-7-19Z"/>
    <path fill="var(--ridge)" opacity=".66" d="M700 89l-58 25-40 31-42-9-78 32-74 5-65 33-85-24-126 44V300h568Z"/>
    <path fill={paint("valley")} d="M0 90l116 37 75 4 26 23 68 11 65 36 49-14 29 4 47-13 31-3 45-13 88 4 61-16v150H0Z"/>
    <path fill="var(--base)" opacity=".6" d="M700 137l-142 59-65 10-152 40-137 23-100 31h596Z"/>
    <g fill="var(--base)">
      {Array.from({length:84}, (_, i) => {
        const x = 196 + i * 6.5
        const y = 279 - (x-196)*.19 + 12*Math.sin(i*.135)
        const k = .22 + (i*43%23)/55
        return <use key={i} href={"#"+id+"fir"} transform={`translate(${x} ${y-k*38}) scale(${k})`}/>
      })}
      <path d="M0 300l198-29 65 9 122-55 135-6 126-50 54 6v125z"/>
      {[630,671,693,603,564,515,332,290].map((x,i) => <use key={x} href={"#"+id+"fir"} transform={`translate(${x} ${[128,88,118,163,180,190,190,156][i]}) scale(${[1.9,3,2,1.1,.96,.92,1.8,3.3][i]})`}/>)}
    </g>
    <g fill="none" stroke="var(--sun)" strokeLinecap="round">
      <path className="learn-route" strokeWidth="2.2" strokeDasharray="3 7" d={route}/>
      <path className="learn-ascent" stroke="var(--lime)" strokeWidth="4" d={route} pathLength="100" strokeDasharray={progress+" 100"}/>
      {progress===100 && <g className="learn-rays">
        {Array.from({length:12},(_,n)=><path key={n} d="M514 9v12" strokeWidth="2" transform={`rotate(${30*n} 514 37)`}/>)}
      </g>}
      {[[481,241],[399,187],[493,119]].map(([x,y])=><g key={x}>
        <circle cx={x} cy={y} r="11" fill="var(--sun)" opacity=".22" stroke="none"/>
        <circle cx={x} cy={y} r="5" strokeWidth="2" fill="var(--base)"/>
      </g>)}
      <path d="M497 67V29" stroke="var(--base)" strokeWidth="2.5"/>
      <path d="M497 30q8-5 19-1t17 1l-7 6 7 8q-8 4-17 0t-19 1Z" stroke="none" fill="var(--flag)"/>
    </g>
  </svg>
}
