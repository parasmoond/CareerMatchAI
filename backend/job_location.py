"""Request-local job ordering. Location hints never grant work eligibility."""
from dataclasses import dataclass
from importlib.resources import files
import re
from typing import Annotated

from fastapi import Header
from sqlalchemy import case, func, literal, select

from backend.models import CandidateProfile, Job

BrowserZone = Annotated[str, Header(alias="X-Time-Zone")]


def _zone_data():
    # zone.tab has a separate country for each zone, including shared UTC offsets.
    root = files("tzdata.zoneinfo")
    def rows(name):
        for line in root.joinpath(name).read_text(encoding="utf-8").splitlines():
            if line and not line.startswith("#"):
                yield line.split("\t")

    names = {code: name for code, name in rows("iso3166.tab")}
    names["GB"] = "United Kingdom"
    zones = {zone: code for code, _, zone, *_ in rows("zone.tab")}
    for line in root.joinpath("tzdata.zi").read_text(encoding="utf-8").splitlines():
        if line.startswith("L "):
            _, canonical, alias = line.split()[:3]
            if canonical in zones:
                zones.setdefault(alias, zones[canonical])
    return names, zones


COUNTRIES, ZONES = _zone_data()
ALIASES = {
    "GB": ("uk", "great britain", "england", "scotland", "wales", "northern ireland"),
    "US": ("usa", "us", "united states of america"),
    "DE": ("deutschland",), "NL": ("nederland",), "AE": ("uae",),
}
# A number of feeds provide only a city. Recognize common markets and spelling variants.
CITIES = {
    "IN": ("bengaluru", "bangalore", "mumbai", "pune", "hyderabad", "chennai",
           "delhi", "noida", "gurugram", "gurgaon", "kolkata", "ahmedabad", "kochi",
           "jaipur", "indore", "chandigarh", "coimbatore", "lucknow"),
    "GB": ("london", "manchester", "edinburgh", "bristol", "leeds", "glasgow"),
    "DE": ("berlin", "munich", "münchen", "hamburg", "frankfurt", "cologne", "köln"),
    "NL": ("amsterdam", "utrecht", "rotterdam", "eindhoven"),
    "US": ("san francisco", "foster city", "mountain view", "new york", "seattle",
           "san diego", "las vegas", "austin", "boston"),
    "FR": ("paris", "lyon"), "CA": ("toronto", "vancouver", "montreal"),
    "AU": ("sydney", "melbourne"), "AE": ("dubai", "abu dhabi"),
}
CITY_ALIASES = (("bengaluru", "bangalore"), ("gurugram", "gurgaon"),
                ("munich", "münchen"), ("cologne", "köln"))
COUNTRY_CODES = {term: code for code, name in COUNTRIES.items()
                 for term in (name.lower(), *ALIASES.get(code, ()))}
CITY_CODES = {city: code for code, cities in CITIES.items() for city in cities}


def _matches(terms):
    # Whole names keep India distinct from Indiana. Escape all profile input.
    pattern = r"(^|[^a-z0-9])(" + "|".join(re.escape(t) for t in terms) + r")([^a-z0-9]|$)"
    return func.lower(Job.location).regexp_match(pattern)


def _country_match(code):
    return _matches((COUNTRIES[code].lower(), *ALIASES.get(code, ()), *CITIES.get(code, ())))


def location_filter(value):
    """A typed location is mandatory. Treat country names as whole names."""
    place = value.strip().lower()
    if place in COUNTRY_CODES:
        return _country_match(COUNTRY_CODES[place])
    for pair in CITY_ALIASES:
        if place in pair:
            return _matches(pair)
    return Job.location.icontains(value.strip(), autoescape=True)


@dataclass(frozen=True)
class Locality:
    label: str = ""
    place: str = ""
    country: str = ""

    def tier(self):
        priorities = []
        if self.place:
            names = next((pair for pair in CITY_ALIASES if self.place in pair), (self.place,))
            first = _matches(names)
            if self.place == "remote":
                first = first | (func.lower(Job.work_mode) == "remote")
            priorities.append((first, 0))
        if self.country:
            priorities.append((_country_match(self.country), 1))
        return case(*priorities, else_=2) if priorities else literal(0)

    def order(self):
        return (self.tier(),) if self.label else ()


def locality(preference="", zone=""):
    label = " ".join((preference or "").split())
    if label.lower() in {"", "any", "anywhere", "any location", "worldwide", "string"}:
        country = ZONES.get(zone)
        return Locality(COUNTRIES[country], country=country) if country else Locality()

    parts = [s.strip() for s in label.lower().split(",") if s.strip()]
    if not parts:
        return Locality()
    place = parts[0]
    country = COUNTRY_CODES.get(parts[-1]) or CITY_CODES.get(place, "")
    return Locality(label, "" if place in COUNTRY_CODES else place, country)


def viewer_locality(connection, user, zone, explicit=""):
    if explicit.strip():
        return Locality()
    saved = connection.scalar(select(CandidateProfile.preferred_location).where(
        CandidateProfile.user_id == user.id
    )) if user else None
    return locality(saved, zone)
