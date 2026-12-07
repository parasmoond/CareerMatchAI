"""Compare published job requirements with text in the candidate's approved résumé."""
import re

from pydantic import BaseModel


class RequirementMatch(BaseModel):
    group: str
    requirement: str
    terms_found: list[str]
    section: str | None
    excerpt: str | None


WEIGHTS = {"Qualifications": 3, "Responsibilities": 2, "Preferred": 1}
RESUME_FIELDS = ("experience", "projects", "education", "certifications", "skills")
STOP = set("""
    a an and as at be by for from in into is of on or our that the their them to with you your
    through including such e g eg etc prior strong good familiarity familiar proficiency proficient
    skills skill experience experienced knowledge understanding ability able relevant preferred
    required qualification qualifications work working worked coursework projects tools tool
    using use used role team other more this these those will we have has demonstrated
""".split())
ALIASES = {
    "postgres": "postgresql", "reactjs": "react", "react.js": "react",
    "js": "javascript", "ts": "typescript", "ms excel": "excel", "microsoft excel": "excel",
    "ms word": "word", "microsoft word": "word", "ms powerpoint": "powerpoint",
    "microsoft powerpoint": "powerpoint", "search engine optimization": "seo",
    "search engine optimisation": "seo", "google analytics 4": "ga4",
    "adobe photoshop": "photoshop", "request for proposal": "rfp", "request for quotation": "rfq",
    "large language models": "llm", "large language model": "llm", "llms": "llm",
    "machine learning": "machinelearning", "ml": "machinelearning",
}
ALIAS_PATTERN = re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, sorted(ALIASES, key=len, reverse=True))) + r")(?!\w)")


def terms(text):
    normalized = ALIAS_PATTERN.sub(lambda m: ALIASES[m.group()], text.casefold())
    return set(re.findall(r"[\w]+(?:\+\+|#)?", normalized)) - STOP


def requirement_lines(description):
    seen = set()
    for block in re.split(r"\n\s*\n", description):
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        if len(lines) < 2:
            continue
        heading = lines[0].casefold()
        if len(heading) > 100:
            continue
        if "internship requirements" in heading or "eligibility" in heading:
            group = "Check eligibility"
        elif re.search(r"bonus|preferred|nice.to.have|desirable", heading):
            group = "Preferred"
        elif re.search(r"qualification|requirement|what you.bring|what you.ll bring|who you are|what.we.re.looking.for|your profile|about you|dein profil|ihr profil|qualifikation|anforderung", heading):
            group = "Qualifications"
        elif re.search(r"responsibilit|duties|what you.ll do|what you will do|in this role|your tasks|aufgaben", heading):
            group = "Responsibilities"
        else:
            continue
        for line in lines[1:]:
            if line.casefold() not in seen:
                seen.add(line.casefold())
                yield group, line


def assess_posting(description, resume):
    entries = [
        (section, entry, terms(entry))
        for section in RESUME_FIELDS
        for entry in resume.get(section, [])
        if entry.strip()
    ]
    available_terms = set().union(*(words for _, _, words in entries))
    evidence = []
    earned = 0.0
    possible = 0
    for group, line in requirement_lines(description):
        words = terms(line)
        found = words & available_terms
        section = excerpt = None
        if group in WEIGHTS and words:
            weight = WEIGHTS[group]
            earned += weight * len(found) / len(words)
            possible += weight
            if found:
                section, excerpt, _ = max(entries, key=lambda entry: len(entry[2] & words))
        else:
            found = set()
        evidence.append(RequirementMatch(group=group, requirement=line, terms_found=sorted(found),
                                         section=section, excerpt=excerpt))
    score = round(100 * earned / possible, 1) if possible else None
    return score, evidence
