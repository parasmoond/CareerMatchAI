import Icon from "./Icon"

const fields = [
  ["Engineering", "Software"],
  ["Design", "Designer"],
  ["Data & analytics", "Data"],
  ["Marketing", "Marketing"],
] as const

export default function FieldGallery({ choose }: { choose: (query: string) => void }) {
  return <section className="cm-fields" id="fields">
    <div className="field-intro">
      <h2>Explore careers</h2>
      <a href="#jobs">All openings <Icon name="launch" /></a>
    </div>
    <div className="field-grid">
      {fields.map(([label, query], index) => (
        <button type="button" key={query} className="field-tile" onClick={() => choose(query)}>
          <small aria-hidden="true">0{index + 1}</small>
          <span>{label}</span>
          <Icon name="launch" size={24} />
        </button>
      ))}
    </div>
  </section>
}
