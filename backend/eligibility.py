"""Structured employer rules and deterministic, candidate-specific assessment."""
from hashlib import sha256
import re
import unicodedata
from typing import Literal
from pydantic import ValidationError

from pydantic import BaseModel, Field, model_validator


def normalized(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def contains(text: str, phrase: str) -> bool:
    return bool(re.search(r"(?<!\w)" + re.escape(normalized(phrase)) + r"(?!\w)", normalized(text)))


def role_key(value: str) -> str:
    text = re.sub(r"\b(back|front)[ -]end\b", r"\1end", normalized(value))
    # Keep the specialization. Never equate two titles merely because both say "engineer".
    return re.sub(r"\b(backend|frontend|software)\s+(?:developer|engineer|engineering|development)\b",
                  r"\1 development", text)


def role_matches(target: str, title: str, families: list[str]) -> bool:
    key = role_key(target)
    if not key:
        return False
    family_keys = {role_key(family) for family in families}
    if contains(role_key(title), key) or key in family_keys:
        return True
    if key in {"backend development", "frontend development"}:
        return key.split()[0] in family_keys
    return False


class Condition(BaseModel):
    kind: Literal["experience_months", "degree_completed", "degree_pursuing", "language",
                  "credential", "enrollment", "availability", "location", "authorization", "other"]
    subject: str  # Exact scope, e.g. "product management", or "any" for unrestricted experience.
    value: str   # Numeric months, degree tier, language level or a precise condition.


class Gate(BaseModel):
    quote: str
    alternatives: list[Condition] = Field(min_length=1)  # OR within one gate; AND between gates.


class Criterion(BaseModel):
    group: Literal["work", "capability", "preferred"]
    quote: str
    concepts: list[str] = Field(min_length=1)  # Alternative names for ONE concept.


class ParsedJob(BaseModel):
    complete: bool
    roles: list[str]
    level: Literal["intern", "entry", "mid", "senior", "lead", "unknown"]
    gates: list[Gate]
    criteria: list[Criterion]


class Preferences(BaseModel):
    roles: list[str] = Field(default_factory=list, max_length=20)
    levels: list[Literal["intern", "entry", "mid", "senior", "lead"]] = Field(default_factory=list)
    experience_months: dict[str, int] = Field(default_factory=dict)
    completed_degrees: dict[str, str] = Field(default_factory=dict)
    studying_degrees: dict[str, str] = Field(default_factory=dict)
    languages: dict[str, str] = Field(default_factory=dict)
    confirmations: dict[str, bool] = Field(default_factory=dict, max_length=2000)

    @model_validator(mode="after")
    def valid_months(self):
        if any(months < 0 or months > 1000 for months in self.experience_months.values()):
            raise ValueError("Use 0–1000 months of confirmed experience.")
        return self


def fingerprint(title, description):
    return sha256(("v2-coverage\0" + title + "\0" + description).encode()).hexdigest()


DEGREES = ["none", "secondary", "associate", "bachelor", "master", "doctorate"]
LANGUAGES = ["none", "a1", "a2", "b1", "b2", "c1", "c2"]


def condition_result(rule, prefs):
    scope, value = normalized(rule.subject), normalized(rule.value)
    facts = {
        "experience_months": prefs.experience_months, "degree_completed": prefs.completed_degrees,
        "degree_pursuing": prefs.studying_degrees, "language": prefs.languages,
    }.get(rule.kind, {})
    facts = {normalized(k): v for k, v in facts.items()}
    actual = facts.get(scope)
    if rule.kind == "experience_months" and value.isdecimal():
        if actual is not None:
            return actual >= int(value)
        if "any" in facts and facts["any"] < int(value):
            return False
    if rule.kind in {"degree_completed", "degree_pursuing", "language"}:
        scale = LANGUAGES if rule.kind == "language" else DEGREES
        if rule.kind == "language" and actual is not None and normalized(actual) == value:
            return True
        if actual is not None and normalized(actual) in scale and value in scale:
            if rule.kind == "degree_pursuing":
                return normalized(actual) == value
            return scale.index(normalized(actual)) >= scale.index(value)
    return None


GENERIC = set("engineering programming development software management experience qualifications skills tools years work project projects data systems system".split())
EVIDENCE_WEIGHTS = {
    "experience": 1.00,
    "projects": 0.95,
    "certifications": 0.80,
    "education": 0.70,
    "skills": 0.60,
}
SECTIONS = tuple(EVIDENCE_WEIGHTS)

# Include only names that mean the same thing. Version numbers and punctuation
# can change a skill's meaning: C, C++, C#, ROS and ROS 2 must stay distinct.
SKILL_ALIASES = {
    "postgres": "postgresql",
    "postgresql": "postgresql",
    "node.js": "nodejs",
    "node js": "nodejs",
    "nodejs": "nodejs",
    "scikit-learn": "scikit learn",
    "sklearn": "scikit learn",
    "scikit learn": "scikit learn",
    "amazon web services": "aws",
    "aws": "aws",
}

_ALIAS_PATTERN = re.compile(
    r"(?<![\w+#])(?:"
    + "|".join(re.escape(name) for name in sorted(SKILL_ALIASES, key=len, reverse=True))
    + r")(?![\w+#])"
)


def canonical_skills(value: str) -> str:
    return _ALIAS_PATTERN.sub(
        lambda match: SKILL_ALIASES[match.group()],
        normalized(value),
    )


def skill_in_text(text: str, concept: str) -> bool:
    phrase = canonical_skills(concept)
    return bool(re.search(
        r"(?<![\w+#])" + re.escape(phrase) + r"(?![\w+#])",
        canonical_skills(text),
    ))

def evidence_for(criterion, resume):
    concepts = [p for p in criterion.concepts if normalized(p) not in GENERIC
                and re.search(r"[^\W\d_]", p) and (len(p.strip()) >= 2 or p.strip() in {"C", "R"})]
    sections = ("experience", "projects") if criterion.group == "work" else SECTIONS
    for section in sections:
        for entry in resume.get(section, []):
            for clause in re.split(r"[;\n]|(?<=[.!?])\s+", entry):
                if re.search(r"\b(no|not|never|without|lack|lacks|lacking|learning about)\b", clause, re.I):
                    continue
                for concept in concepts:
                    if skill_in_text(clause, concept):
                        return section, entry, concept
    return None, None, None


def evaluate(job_id, title, parsed, prefs, resume, *, counts_by_reason=None):
    def excluded(reason):
        if counts_by_reason is not None:
            counts_by_reason[reason] += 1
        return None

    if not parsed.complete or not prefs.roles:
        return excluded("incomplete")
    aligned = any(role_matches(role, title, parsed.roles) for role in prefs.roles)
    if not aligned:
        return excluded("role")
    if prefs.levels and parsed.level not in prefs.levels:
        return excluded("level")
    checks = []
    pending = False
    for gate in parsed.gates:
        outcomes = [condition_result(rule, prefs) for rule in gate.alternatives]
        key = sha256((job_id + "\0" + normalized(gate.quote)).encode()).hexdigest()
        result = True if True in outcomes else False if all(x is False for x in outcomes) else prefs.confirmations.get(key)
        if result is False:
            return excluded("eligibility")
        pending |= result is None
        checks.append(dict(key=key, quote=gate.quote, status="unknown" if result is None else "satisfied"))
    evidence = []
    scores = {}
    seen = set()
    for criterion in parsed.criteria:

        identity = (
            criterion.group,
            normalized(criterion.quote),
            normalized(criterion.concepts[0]),
        )

        if identity in seen:
            continue

        seen.add(identity)

        section, excerpt, concept = evidence_for(criterion, resume)

        credit = EVIDENCE_WEIGHTS.get(section, 0) if excerpt else 0

        scores.setdefault(criterion.group, []).append(credit)

        evidence.append(dict(
            group = criterion.group,
            requirement = criterion.quote,
            section = section,
            excerpt = excerpt,
            terms_found = [concept] if concept else [],
        ))

    weights = {
        "work": 50,
        "capability": 40,
    }

    if not any(
        any(scores.get(group, []))
        for group in weights
    ):
        return excluded("evidence")

    earned = 0
    possible = 0

    for group, weight in weights.items():
        if group in scores:
            values = scores[group]

            earned += weight * sum(values) / len(values)
            possible += weight


    final_score = earned/possible

    if scores.get("preferred"):
        preferred = scores["preferred"]

        final_score = (
            0.90*final_score + 0.10 * sum(preferred) / len(preferred)
        )

    return dict(
        match_score = None if pending else round(final_score*100 , 1),
        evidence=evidence,
        checks = checks,
        pending= pending,
    )


PreparationStatus = Literal["awaiting", "incomplete", "ready"]


def preparation_status(title: str, description: str, cache: dict) -> PreparationStatus:
    if cache.get("fingerprint") != fingerprint(title, description):
        return "awaiting"

    try:
        rules = ParsedJob.model_validate(cache.get("rules"))
    except ValidationError:
        return "incomplete"

    return "ready" if rules.complete else "incomplete"
