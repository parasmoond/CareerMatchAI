import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react"
import { mountFolds } from "./landingMotion"
import JobExplorer from "./JobExplorer"
import RoadmapPreview from "./RoadmapPreview"
import LineIcon from "./Icon"
import "@fontsource-variable/plus-jakarta-sans"
import "./Landing.css"
import "./Showcase.css"
import "./Expedition.css"

const headline = "Find work that fits."
const year = new Date().getFullYear()

const links = [
  ["Find jobs", "#jobs"],
  ["How it works", "#how-it-works"],
  ["AI assistant", "#assistant"],
  ["Learning", "#learning"],
  ["FAQs", "#faq"],
]

const steps = [
  ["Review your experience", "Upload a PDF and check the skills, projects and work history we found. Add anything we missed before you save."],
  ["Check the requirements", "See how your experience compares with the posting. If an employer asks for something your résumé doesn’t cover, like work authorization, you can confirm it yourself."],
  ["Choose what to practice", "Pick a role and tell us how much time you have. Your roadmap breaks the work into weekly assignments."],
]

const conversations = [
  ["Which requirements do I meet?", "Your sales dashboard shows you can query data in SQL and present it in Tableau. The posting also mentions Python. I couldn’t find an example of that in your résumé."],
  ["How can I show Python skills?", "Try rebuilding your sales report in Python. Read the orders from a CSV, group revenue by month with pandas, then compare your totals with the SQL report."],
  ["What should I put on my résumé?", "Once you’ve built and checked the report, try this bullet. “Built a monthly sales report in Python and validated the results against SQL queries.” Add a measured result if you have one."],
]

const questions = [
  ["Can I search without a résumé?", "Yes. You can search and compare openings right here. Sign in to save jobs, filter by employment type or use semantic search. Save a résumé when you want personalized matches."],
  ["What happens when I upload my résumé?", "CareerMatchAI sends the text extracted from your PDF to Gemini to create a draft. Review your details, skills, education and projects before you save them for matching."],
  ["How does matching work?", "CareerMatchAI checks your preferences and résumé against the requirements it can identify in a job posting. Some roles need you to confirm details such as work authorization. The match score describes alignment with the listing. It can’t predict a hiring decision."],
  ["What if I’m missing a skill?", "Open a job’s skill-gap analysis to see what your résumé supports and where evidence is missing. If you already have the skill, add an example. If you want to learn it, create a roadmap for that role."],
  ["Can I come back to a shortlist?", "Yes. In your workspace, use the bookmark on an opening. You can revisit it in Saved jobs and compare two saved roles. Selections on the public page only last while you’re here."],
  ["Where do I apply for a job?", "Select “View posting” on an opening to visit the original listing. Review the details there and follow the employer’s application instructions."],
]

const icons = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  menu: "M3 7h18M3 17h18",
  close: "m5 5 14 14M19 5 5 19",
  check: "m4 12 5 5L20 6",
  plus: "M4 12h16M12 4v16",
  spark: "M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Zm9-2v6m-3-3h6",
  file: "M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h5",
  target: "M20 12a8 8 0 1 1-8-8M12 12l9-9M17 3h4v4M16 12a4 4 0 1 1-4-4",
  path: "M5 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm14 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8 5h9a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 0 0 7h9",
}

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>
}

function Brand() {
  return <a className="cm-brand" href="#top"><img width="36" height="36" alt="" src="/favicon.svg" />CareerMatchAI</a>
}

function Navigation() {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState("")
  const toggle = useRef<HTMLButtonElement>(null)
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    // Watch a narrow band under the header instead of reading each section on every scroll.
    let observer: IntersectionObserver
    function trackSections() {
      observer?.disconnect()
      const y = Math.max(90, Math.round(window.innerHeight * .24))
      observer = new IntersectionObserver(entries => {
        const current = entries.find(entry => entry.isIntersecting)
        if (current) {
          const id = current.target.id
          setActive(id === "preferences" ? "#how-it-works" : "#" + id)
        } else {
          setActive(previous => entries.some(entry => "#" + entry.target.id === previous ||
            (entry.target.id === "preferences" && previous === "#how-it-works")) ? "" : previous)
        }
      }, {rootMargin: "-" + y + "px 0px " + (y + 1 - window.innerHeight) + "px 0px"})
      document.querySelectorAll(".cm-home main > section[id]").forEach(el => observer.observe(el))
    }
    trackSections()
    window.addEventListener("resize", trackSections)
    return () => { observer.disconnect(); window.removeEventListener("resize", trackSections) }
  }, [])
  useEffect(() => {
    if (open) nav.current?.querySelector("a")?.focus({preventScroll:true})
  }, [open])
  return <header className="cm-header" onKeyDown={e => {
    if (open && e.key === "Escape") { setOpen(false); toggle.current?.focus() }
  }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <div className="cm-bar" onClick={e => { if ((e.target as Element).closest("a")) setOpen(false) }}>
      <Brand />
      <nav ref={nav} id="cm-nav" aria-label="Homepage" data-open={open}>
        {links.map(([label, href]) => <a key={href} href={href} aria-current={active === href ? "location" : undefined}>{label}</a>)}
        <a className="cm-menu-signup" href="/signup">Create an account <Icon name="arrow" /></a>
      </nav>
      <div className="cm-actions">
        <a href="/login">Sign in</a>
        <a className="cm-btn" href="/signup">Sign up <Icon name="arrow" /></a>
        <button type="button" ref={toggle} className="cm-menu" aria-expanded={open} aria-controls="cm-nav"
          aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
          <Icon name={open ? "close" : "menu"} />
        </button>
      </div>
    </div>
  </header>
}

const previews = [
  { role: "Data Analyst", area: "Analytics", score: 84, skills: ["SQL", "Tableau", "Dashboards"],
    evidence: "You queried orders in SQL and built a monthly sales dashboard in Tableau. The analyst role asks for both skills.", gap: "Rebuild the sales report in Python." },
  { role: "UX Designer", area: "Product design", score: 82, skills: ["Figma", "Prototyping", "Research"],
    evidence: "Your onboarding redesign connects interview findings to changes in the signup flow.", gap: "Test the prototype with real users." },
  { role: "Backend Engineer", area: "Engineering", score: 91, skills: ["Python", "REST APIs", "PostgreSQL"],
    evidence: "Your ticket tracker uses authenticated APIs and database queries to manage support requests.", gap: "Add tests for API failures." },
]

function MatchPreview() {
  const [index, setIndex] = useState(0)
  const item = previews[index]
  return <section className="cm-preview" aria-label="Example résumé matches">
    <div className="cm-sample-head"><span><Icon name="spark" /> Example match</span>
      <div>
        <button aria-label="Previous example" onClick={() => setIndex((index + previews.length - 1) % previews.length)}><Icon name="arrow" /></button>
        <button aria-label="Next example" onClick={() => setIndex((index + 1) % previews.length)}><Icon name="arrow" /></button>
      </div>
    </div>
    <div className="cm-sample-body" aria-live="polite" aria-atomic="true">
      <div key={item.role}>
        <div className="cm-sample-title"><div><h2>{item.role}</h2><span>{item.area} · Full time</span></div>
          <div className="cm-fit"><svg aria-hidden="true" viewBox="0 0 80 80" fill="none" strokeWidth="5">
            <circle cx="40" cy="40" r="36" stroke="currentColor" opacity=".17" />
            <circle cx="40" cy="40" r="36" stroke="currentColor" strokeLinecap="round"
              transform="rotate(-90 40 40)" pathLength="100" strokeDasharray={item.score + " 100"} />
          </svg><strong>{item.score}%</strong></div>
        </div>
        <div className="cm-sample-skills">{item.skills.map(skill => <span key={skill}><Icon name="check"/>{skill}</span>)}</div>
        <h3>Why it fits</h3><p>{item.evidence}</p>
        <div className="cm-sample-next"><Icon name="path"/><div><h3>Project to try</h3><p>{item.gap}</p></div></div>
      </div>
    </div>
  </section>
}

const stepIcons = ["file", "target", "path"] as const
const stepNames = ["Résumé review", "Job match", "Learning roadmap"]

function Example({ step }: { step: number }) {
  return <div className="cm-stage">
    <div className="cm-paper">
      <div className="cm-paper-title">
        <span><Icon name={stepIcons[step]} /></span>
        <div><small>{stepNames[step]} · Example</small>
          <strong>{["Alex Morgan", "Data Analyst", "Python for analytics"][step]}</strong></div>
      </div>
      {step === 0 && <>
        <b>Project</b><p>Queried orders in SQL and built a monthly sales dashboard in Tableau.</p>
        <b>Skills found</b><div className="cm-tags"><span>SQL</span><span>Tableau</span><span>Data visualization</span></div>
        <span className="cm-scan" aria-hidden="true" />
      </>}
      {step === 1 && <div className="cm-score">
        <div><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" /><circle cx="50" cy="50" r="44" pathLength="100" strokeDasharray={previews[0].score + " 100"}/></svg><strong>{previews[0].score}%</strong></div>
        <ul><li><Icon name="check" />SQL</li><li><Icon name="check" />Tableau</li><li><Icon name="plus" />Build Python skills</li></ul>
      </div>}
      {step === 2 && <ol>{["Read a CSV in Python", "Group monthly sales", "Validate results with SQL"].map((task, i) =>
        <li key={task}><span>{i + 1}</span>{task}</li>)}</ol>}
    </div>
  </div>
}

function Walkthrough() {
  return <section id="how-it-works" className="cm-walk">
    <div className="cm-section">
      <div className="cm-tour-heading">
        <span className="cm-label">How it works</span>
        <h2>From résumé to <em>roadmap.</em></h2>
        <nav aria-label="Jump to a walkthrough step">
          {stepNames.map((name, i) => <a key={name} href={"#step-" + (i + 1)}>
            <Icon name={stepIcons[i]} />{name}
          </a>)}
        </nav>
      </div>
      <div className="cm-deck">
        {steps.map(([title, copy], i) => <Fragment key={title}>
          <div className="cm-waypoint" id={"step-" + (i + 1)} />
          <article className="cm-sheet" data-step={i}>
          <div className="cm-panel">
            <div className="cm-panel-copy">
              <span className="cm-kicker">0{i + 1} <i /> {stepNames[i]}</span>
              <h3>{title}</h3>
              <p>{copy}</p>
            </div>
            <Example step={i} />
            <span className="cm-shade" aria-hidden="true" />
          </div>
          </article>
        </Fragment>)}
      </div>
    </div>
  </section>
}

function PreferencesTour() {
  const features = [
    ["sliders", "Set your preferences", "Choose target roles and experience levels. Tell the assistant where you want to work and review changes before they’re saved."],
    ["bookmark", "Keep a shortlist", "Bookmark roles as you browse. Compare two saved jobs by location, work setup and requirements before you apply."],
    ["match", "Refine your matches", "Choose “More like this” or “Less like this” on a recommendation to guide future rankings. Select it again to undo your feedback."],
  ] as const
  return <section id="preferences" className="cm-personal">
    <div className="cm-section cm-reveal">
      <div className="cm-overlook">
        <img src="/work/studio.webp" srcSet="/work/studio.webp 1600w, /work/studio-4k.webp 3840w" sizes="90vw" alt="" loading="lazy"/>
        <span className="cm-label">Your workspace</span>
        <h2>Choose what <br/><em>matters to you.</em></h2>
      </div>
      <div className="cm-features">
        {features.map(([icon,title,copy]) => <article key={title}>
          <LineIcon name={icon} size={26}/><h3>{title}</h3><p>{copy}</p>
        </article>)}
      </div>
    </div>
  </section>
}

function AssistantPreview() {
  const [question, setQuestion] = useState(0)
  return <section id="assistant" className="cm-assistant">
    <div className="cm-section cm-reveal">
      <div>
        <span className="cm-label"><Icon name="spark" /> AI assistant</span>
        <h2>Ask about <br /><em>a specific role.</em></h2>
        <p>The analyst posting mentions Python. Alex has used SQL and Tableau. Choose a question to see how Alex could add Python to the same project.</p>
      </div>
      <div className="cm-chat">
        <strong><Icon name="spark" /> Sample conversation</strong>
        <div className="cm-thread" key={question} aria-live="polite">
          <p>{conversations[question][0]}</p><p>{conversations[question][1]}</p>
        </div>
        <div>{conversations.map(([prompt], i) => <button type="button" key={prompt}
          aria-pressed={question === i} onClick={() => setQuestion(i)}>{prompt}</button>)}</div>
      </div>
    </div>
  </section>
}

export default function Landing() {
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches)
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (paused) page.current?.querySelector(".cm-wordmark")?.classList.remove("cm-rising")
    if (!paused) return mountFolds(page.current!)
  }, [paused])
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setPaused(media.matches)
    media.addEventListener("change", sync)
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        if (entry.target.classList.contains("cm-wordmark") && page.current?.dataset.paused === "false") {
          entry.target.classList.add("cm-rising")
        }
        entry.target.classList.add("cm-visible")
        observer.unobserve(entry.target)
      }
    }, { threshold: 0 })
    // Start each example when it arrives, even if the section above it is tall.
    page.current?.querySelectorAll(".cm-reveal > *, .cm-features article, .cm-tour-heading, .cm-wordmark").forEach(el => observer.observe(el))
    return () => { observer.disconnect(); media.removeEventListener("change", sync) }
  }, [])

  return <div className="cm-home" id="top" data-paused={paused} ref={page}>
    <Navigation />
    <main>
      <div className="cm-cover">
      <section className="cm-hero">
        <img className="cm-view" src="/work/outlook.webp" srcSet="/work/outlook.webp 1600w, /work/outlook-4k.webp 3840w"
          sizes="100vw" alt="" fetchPriority="high" />
        <span className="cm-shade" aria-hidden="true" />
        <div className="cm-copy">
          <h1 aria-label={headline}>{headline.split(" ").map((word, i) =>
            <Fragment key={word}>{i===2 && <br/>}<span aria-hidden="true">{Array.from(word, (letter, j) =>
              <b key={j} style={{animationDelay: (i * 4 + j) * 78 + "ms"}}>
                {letter === "." ? <svg className="cm-glint" viewBox="0 0 32 32" aria-hidden="true">
                  <path d="M16 0C18 12 20 14 32 16C20 18 18 20 16 32C14 20 12 18 0 16C12 14 14 12 16 0Z"/>
                </svg> : letter}
              </b>
            )}</span></Fragment>
          )}</h1>
          <div className="cm-invite">
            <p>Compare your résumé with real openings. <br/>See where you fit and what to learn.</p>
            <div>
              <a className="cm-btn" href="#jobs">Browse jobs <Icon name="arrow" /></a>
              <a className="cm-btn cm-alt" href="/signup">Create an account <Icon name="arrow" /></a>
            </div>
          </div>
        </div>
        <a className="cm-scroll-cue" href="#fields" aria-label="Scroll to explore careers">
          <svg width="20" height="24" viewBox="0 0 20 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m4 6 6 6 6-6" /><path d="m4 12 6 6 6-6" />
          </svg>
        </a>
      </section>
      </div>
      <JobExplorer />
      <section className="cm-evidence">
        <div className="cm-section cm-reveal">
          <div><span className="cm-label">Inside a match</span>
            <h2>What counts as <em>experience?</em></h2>
            <p>A sales dashboard can show SQL skills. A prototype can show how you test ideas. Browse the examples to see which parts of a project matter for each role.</p>
            <a className="cm-btn" href="/signup">Check my résumé <Icon name="arrow" /></a>
          </div>
          <MatchPreview />
        </div>
      </section>
      <Walkthrough />
      <PreferencesTour />
      <AssistantPreview />
      <RoadmapPreview />
      <section id="faq" className="cm-section cm-faq cm-reveal">
        <div><span className="cm-label">FAQs</span><h2>Before you <br /><em>apply.</em></h2></div>
        <div>{questions.map(([title, answer]) => <details key={title} name="cm-questions">
          <summary>{title}<Icon name="plus" /></summary><p>{answer}</p>
        </details>)}</div>
      </section>
      <section className="cm-night">
        <img className="cm-view" loading="lazy" src="/work/headquarters.webp"
          srcSet="/work/headquarters.webp 1600w, /work/headquarters-4k.webp 3840w" sizes="100vw" alt="" />
        <div className="cm-reveal"><h2>Have a job<br/>in mind?</h2>
          <p>Save the opening and compare it with your résumé.</p>
          <a className="cm-btn" href="/signup">Create your account <Icon name="arrow" /></a>
        </div>
      </section>
    </main>
    <footer>
      <div className="cm-foot-links">
        <div><Brand/><p>A workspace for your job search, shortlist and learning plans.</p></div>
        <nav aria-label="Find work">
          <strong>Find work</strong>
          <a href="#jobs">Browse openings</a>
          <a href="#how-it-works">How matching works</a>
          <a href="#preferences">Your workspace</a>
        </nav>
        <nav aria-label="Career tools">
          <strong>Career tools</strong>
          <a href="#assistant">AI assistant</a>
          <a href="#learning">Learning roadmaps</a>
          <a href="#faq">FAQs</a>
        </nav>
        <nav aria-label="Account">
          <strong>Account</strong>
          <a href="/login">Sign in</a>
          <a href="/signup">Create an account</a>
          <a href="/forgot-password">Reset password</a>
          <a href="/privacy.html">Privacy and AI</a>
          <a href="https://www.arbeitnow.com/" rel="noreferrer" target="_blank">Arbeitnow job board</a>
        </nav>
      </div>
      <div className="cm-wordmark" aria-hidden="true">
        {Array.from("CareerMatchAI", (letter, index) => (
          <span key={index} style={{ animationDelay: index * 175 + "ms" }}>{letter}</span>
        ))}
      </div>
      <div className="cm-bar"><span>© {year} CareerMatchAI</span>
        <a href="#top">Back to top <Icon name="arrow" /></a>
      </div>
    </footer>
  </div>
}
