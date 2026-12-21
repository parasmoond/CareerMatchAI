import { memo, useId } from "react"

// All positions share the trail's 560 × 340 coordinate system.
export default memo(function Summit() {
  const key = useId()
  const fill = (id: string) => "url(#" + key + id + ")"
  const fir = (x: number, y: number, scale: number, id: number) =>
    <use key={id} href={"#" + key + "pine"} transform={`translate(${x} ${y}) scale(${scale})`}/>
  return <svg className="learn-summit" aria-hidden="true" viewBox="0 0 560 340" preserveAspectRatio="none">
    <defs>
      <linearGradient id={key+"sky"} x2="0" y2=".56">
        <stop stopColor="var(--sky)"/><stop offset="1" stopColor="var(--light)"/>
      </linearGradient>
      <linearGradient id={key+"slope"} x1=".8" y1="0" x2=".64" y2=".93">
        <stop stopColor="var(--rock)"/><stop offset=".58" stopColor="var(--ridge)"/><stop offset="1" stopColor="var(--base)"/>
      </linearGradient>
      <radialGradient id={key+"sun"}>
        <stop stopColor="var(--sun)" stopOpacity=".86"/><stop offset="1" stopColor="var(--sun)" stopOpacity="0"/>
      </radialGradient>
      <linearGradient id={key+"river"} x2=".3" y2="1">
        <stop stopColor="var(--sun)"/><stop offset=".5" stopColor="var(--far)"/><stop offset="1" stopColor="var(--sky)"/>
      </linearGradient>
      <g id={key+"pine"}>
        <path fill="var(--base)" d="M-1 0v-8l-9 1 5-7-3 1 5-8-3 1 4-8-2 1 4-13 4 13-2-1 4 8-3-1 5 8-3-1 5 7-9-1v8Z"/>
        <path fill="var(--glacier)" opacity=".23" d="M0-40l-2 12 1-1-2 6-3 3 4-8-2 1zm0 21-4 5-4 1 5-8-3 1 5-8z"/>
      </g>
    </defs>
    <path fill={fill("sky")} d="M0 0h560v340H0z"/>
    <g fill="var(--sun)">
      <circle cx="158" cy="83" r="133" fill={fill("sun")}/>
      <circle cx="158" cy="83" r="50" opacity=".14"/>
      <circle cx="158" cy="83" r="32"/>
      {Array.from({length:44},(_,i)=><circle key={i} cx={(i*97)%560} cy={(i*i*11)%96} r={.45+i%4*.23} opacity=".65"/>)}
      <g className="learn-cloud" opacity=".51">
        <path d="M36 87l44-4 29 1 29-5 53 6-80 3zm134 22 69-8 48 4 27 3zm145-66 56-8 33 6zM447 83l78-9 41 9Z"/>
      </g>
    </g>
    <path d="M221 60q7-2 12 4 3-7 10-8m10-10q4-1 7 3 2-4 7-5m-42 33q4-1 7 3 2-5 7-5" stroke="var(--base)" strokeWidth="1.6" opacity=".65" fill="none"/>
    <path fill="var(--far)" d="M0 114l36-9 41 24 37-13 42 22 28-5 44 14 39-35 9 3 30-23 19 11 31-9 40 13 41-22 36 22 42-29 16 1 29-27v288H0Z"/>
    <path fill="var(--glacier)" opacity=".76" d="M226 147l41-35 9 3 30-23 19 11-17-2-4 9-8-2-14 14-17-3zM471 109l44-31 16 1 29-27-18 31-10 6-13-6Z"/>
    <path fill="var(--rock)" d="M0 67l54 32 18 1 35 29 31 6 43 30 63-7 38-21 76 23 107-25 95-27v232H0Z"/>
    <path fill={fill("river")} d="M120 169l158-6-45 17-50 5 13 6-60 13-77 3z"/>
    <path fill="var(--ridge)" d="M0 106l69 29 32 32 68 15-76 11 59 19-15 90H0Z"/>
    <path fill={fill("slope")} d="M0 223l60-3 65-28 53-7 34-36 47 2 30-26 39-2 38-35 14 1 38-29 17 10 24 30 19 7 39 39 43-21v215H0Z"/>
    <path fill="var(--glacier)" d="M280 140l48-17 38-35 14 1 38-29 17 10 24 30 19 7 39 39-38-26-14-2-26-23 11 28-29-32-4 16-11-6-32 34 23-39-39 24 14-19-29 28-30 2Z"/>
    <path fill="var(--far)" opacity=".75" d="M418 60l17 10 24 30 19 7 39 39-38-26-14-2-26-23 11 28-29-32 2-13z"/>
    <path fill="var(--base)" opacity=".43" d="M421 90l29 32-11-27 26 23 14 2 38 26 43-21v96l-67-17-25-38-24-9 6-19z"/>
    <path fill="var(--glacier)" opacity=".13" d="M408 111l-67 53-53 8-33 32-57 3 27-22 51-24 6-10 47-8zm-38 64-64 46-98 12-68 32-140 18v-23l129-6 53-34 98-9z"/>
    <path fill="var(--ridge)" d="M0 242l114-17 52-11 96 11 61-5 68-32 75-4 94-44v200H0Z"/>
    <g opacity=".63">{Array.from({length:74},(_,i)=>{
      const x = i*8
      return fir(x,245-x*.14+11*Math.sin(i*.23),.32+(i*37%17)/49,i)
    })}</g>
    <path fill={fill("slope")} d="M0 240q125-39 211-17t172-17l60-11 117-42v187H0Z"/>
    <path fill="var(--glacier)" opacity=".13" d="M101 277l72-36 115 5 74-29 131-28-107 37-55 32-129-4zm244 32 88-39 80-4 47-34v35l-113 23Z"/>
    {[ [20,259,2.5],[62,243,1.5],[95,241,1.1],[114,249,.88],[141,236,.52],[178,212,.62],[166,216,.83],[483,195,1.3],[510,191,2],[549,206,3.1],[517,216,1.5],[464,208,1.2],[454,238,.66] ].map(([x,y,s],i)=>fir(x,y,s,i))}
    <path fill="var(--base)" d="M0 312q134-24 207-11t145 9l102-48 106-28v106H0Z"/>
    {/* The lit trailhead cabin */}
    <g transform="translate(60 284)">
      <ellipse cy="8" rx="36" ry="6" fill="#061826" opacity=".4"/>
      <path fill="#784932" d="M-20 6v-20l14-12 20 4 9 11V6Z"/>
      <path fill="#3b3030" d="M6-33h6v13H6zM-6-25 9-9V6h14v-20Z"/>
      <path fill="var(--glacier)" d="M-26-10l19-20 23 3 13 16-19 2-17-16-15 15Z"/>
      <path fill="#ffc978" d="M-15-8h6v6h-6zm10-1h6V6h-6zm18 3h5v5h-5z"/>
      <circle cx="-1" cy="-3" r="32" fill={fill("sun")} opacity=".35"/>
    </g>
    <g>{[0,21,116,149,192,338,374,422,445,492,534,562].map((x,i)=>fir(x,355-i*2.4,1+(i*13%9)*.17,i))}</g>
  </svg>
})
