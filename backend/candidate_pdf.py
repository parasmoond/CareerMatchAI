"""Private, in-memory A4 account report. Candidate text is never interpreted as markup."""
from collections import defaultdict
from datetime import datetime, timezone
from io import BytesIO
from itertools import groupby
from pathlib import Path
from unicodedata import normalize

from PIL import Image, UnidentifiedImageError
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont, shapeStr
from reportlab.pdfgen.canvas import Canvas

WIDTH, HEIGHT = A4
MARGIN = 42
RIGHT = WIDTH - MARGIN
INK, BODY, MUTED = "#121016", "#302B35", "#665D6B"
ROSE, PINK, BLUSH = "#AA084A", "#FF4589", "#FFE7F0"
REGULAR, BOLD = "NotoSans-Regular", "NotoSans-Bold"
SCRIPTS = ("Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil",
           "Telugu", "Kannada", "Malayalam")
for file in Path(__file__).with_name("report_fonts").glob("*.ttf"):
    pdfmetrics.registerFont(TTFont(file.stem, str(file)))


def runs(text, font):
    def face(char):
        i = (ord(char) - 0x900) // 128
        return f"NotoSans{SCRIPTS[i]}-Regular" if 0 <= i < len(SCRIPTS) else font

    for name, chars in groupby(text, face):
        value = "".join(chars)
        if name == font:
            # Keep unsupported symbols identifiable instead of printing missing glyph boxes.
            glyphs = pdfmetrics.getFont(name).face.charWidths
            value = "".join(c if ord(c) in glyphs else f"[U+{ord(c):04X}]" for c in value)
        else:
            value = shapeStr(value, name, 10)
        yield name, value


def width(text, size, font):
    return sum(pdfmetrics.stringWidth(s, name, size) for name, s in runs(text, font))


def lines(value, available, size, font):
    """Wrap paragraphs, including uninterrupted URLs and external job identifiers."""
    space = width(" ", size, font)
    for paragraph in normalize("NFC", str(value)).splitlines():
        current, used = [], 0
        for word in paragraph.split():
            length = width(word, size, font)
            if current and used + space + length > available:
                yield " ".join(current)
                current, used = [], 0
            if length > available:
                part, length = "", 0
                for char in word:
                    advance = width(char, size, font)
                    if part and length + advance > available:
                        yield part
                        part, length = "", 0
                    part += char
                    length += advance
                word = part
            used += length + (space if current else 0)
            current.append(word)
        if current:
            yield " ".join(current)


def date(value):
    if isinstance(value, datetime):
        return value.strftime("%d %b %Y")
    return str(value or "")


def label(key):
    return key.replace("_", " ").capitalize()


class Report:
    def __init__(self, stream):
        self.c = Canvas(stream, pagesize=A4, pageCompression=1)
        self.c.setTitle("CareerMatchAI | Personal report")
        self.c.setAuthor("CareerMatchAI")
        self.today = datetime.now(timezone.utc).strftime("%d %b %Y")
        self.section_number = 0
        self.topic = ""
        self.page(first=True)

    def text(self, x, y, value, size=10, font=REGULAR, color=BODY):
        self.c.setFillColor(color)
        for name, s in runs(str(value), font):
            obj = self.c.beginText(x, y)
            obj.setFont(name, size)
            obj.textOut(s)
            self.c.drawText(obj)
            x += pdfmetrics.stringWidth(s, name, size)

    def box(self, x, y, w, h, color, radius=0):
        self.c.setFillColor(color)
        self.c.roundRect(x, y, w, h, radius, fill=1, stroke=0)

    def page(self, first=False):
        c = self.c
        if not first:
            c.showPage()
        top = HEIGHT - (221 if first else 60)
        self.box(0, top, WIDTH, HEIGHT-top, INK)
        if first:
            # Fine rose contours sweep behind the portrait, clipped to the masthead.
            c.saveState()
            clip = c.beginPath()
            clip.rect(0, top, WIDTH, HEIGHT-top)
            c.clipPath(clip, stroke=0)
            c.setLineWidth(.7)
            for i in range(62):
                c.setStrokeColorRGB(.27+i*.011, .05+i*.002, .19+i*.005)
                c.bezier(190+i*5, top-15, 465+i, top+106-i*2,
                         360+i*4, HEIGHT+15-i*2, WIDTH+28, HEIGHT+8-i*2.4)
            c.restoreState()
        y = HEIGHT-35
        c.setLineWidth(4)
        c.setStrokeColor(PINK)
        c.arc(MARGIN, y-3, MARGIN+14, y+11, 50, 275)
        self.box(MARGIN+12, y+7, 4, 4, "#FFD3E6", 1)
        self.text(MARGIN+23, y, "CareerMatchAI", 12, BOLD, "#FFFFFF")
        stamp = "PERSONAL REPORT     /     "+self.today.upper()
        self.text(RIGHT-width(stamp, 7.5, BOLD), y+1, stamp, 7.5, BOLD, BLUSH)
        self.box(MARGIN, 43, RIGHT-MARGIN, .7, "#DDD6DF")
        self.box(MARGIN, 43, 32, 2, PINK)
        self.text(MARGIN, 25, "PRIVATE     /     For your records", 8, BOLD, MUTED)
        self.text(RIGHT-40, 25, f"PAGE  {c.getPageNumber():02}", 8, BOLD, ROSE)
        self.y = top - 26
        if not first and self.topic:
            self.text(MARGIN, self.y, self.topic.upper()+"    /    CONTINUED", 8, BOLD, ROSE)
            self.y -= 22

    def need(self, height):
        if self.y - height < 52:
            self.page()

    def block(self, value, x=MARGIN, size=10, font=REGULAR, color=BODY, after=5):
        leading = size * 1.48
        for line in lines(value, RIGHT-x, size, font):
            self.need(leading)
            self.text(x, self.y, line, size, font, color)
            self.y -= leading
        self.y -= after

    def section(self, title, minimum=95):
        self.topic = ""
        self.need(minimum)
        self.section_number += 1
        self.topic = title
        self.c.bookmarkPage(str(self.section_number))
        self.c.addOutlineEntry(title, str(self.section_number))
        self.y -= 12
        self.box(MARGIN, self.y-5, 26, 22, INK, 6)
        self.text(MARGIN+7, self.y+2, f"{self.section_number:02}", 10, BOLD, "#FF87B6")
        self.text(MARGIN+35, self.y, title, 17, BOLD, INK)
        start = MARGIN+49+width(title, 17, BOLD)
        self.box(start, self.y+5, RIGHT-start, .7, "#E6DFE7")
        self.y -= 28

    def subhead(self, title):
        self.need(45)
        self.y -= 5
        self.block(title, size=11, font=BOLD, color=ROSE, after=3)

    def pair(self, key, value):
        if value is None or value == "" or value == [] or value == {}:
            return
        self.need(22)
        if isinstance(value, bool):
            value = "Yes" if value else "No"
        if width(key, 9, BOLD) > 136:
            self.block(key, size=9, font=BOLD, color=MUTED, after=1)
        else:
            self.text(MARGIN, self.y, key, 9, BOLD, MUTED)
        self.block(date(value) if isinstance(value, datetime) else value, MARGIN+145)

    def details(self, mapping):
        for key, value in mapping.items():
            if isinstance(value, dict):
                if value:
                    self.subhead(label(key))
                    self.details(value)
            elif isinstance(value, list):
                if any(isinstance(item, dict) for item in value):
                    self.subhead(label(key))
                    for item in value:
                        if isinstance(item, dict):
                            self.details(item)
                        else:
                            self.block(item)
                else:
                    self.pair(label(key), "  ·  ".join(map(str, value)))
            else:
                self.pair(label(key), value)

    def chips(self, skills):
        x = MARGIN
        for skill in skills:
            for part in lines(skill, RIGHT-MARGIN-20, 9, BOLD):
                length = width(part, 9, BOLD)+18
                if x+length > RIGHT:
                    self.y -= 26
                    x = MARGIN
                self.need(24)
                self.box(x, self.y-6, length, 20, BLUSH, 10)
                self.text(x+9, self.y, part, 9, BOLD, ROSE)
                x += length+6
        self.y -= 27

    def masthead(self, name, role, photo, metrics):
        c = self.c
        self.text(MARGIN, HEIGHT-77, "C A N D I D A T E    P R O F I L E", 8, BOLD, "#FF82B5")
        for size in (32, 26, 21, 16, 13):
            title = list(lines(name, 385, size, BOLD))
            if len(title) <= 2:
                break
        if len(title) > 2:
            title, size = ["Your career profile"], 28
        for i, line in enumerate(title):
            self.text(MARGIN, HEIGHT-120-i*size*1.17, line, size, BOLD, "#FFFFFF")
        if len(title) == 1 and role and width(role, 12, REGULAR) <= 380:
            self.text(MARGIN, HEIGHT-146, role, 12, REGULAR, BLUSH)
        cx, cy = RIGHT-48, HEIGHT-113
        c.setFillColor(PINK)
        c.circle(cx, cy, 46, stroke=0, fill=1)
        portrait = None
        if photo:
            try:
                with Image.open(BytesIO(photo), formats=["JPEG"]) as image:
                    portrait = ImageReader(image.convert("RGB"))
            except (UnidentifiedImageError, OSError, ValueError):
                pass
        if portrait:
            c.saveState()
            path = c.beginPath()
            path.circle(cx, cy, 43)
            c.clipPath(path, stroke=0)
            c.drawImage(portrait, cx-43, cy-43, 86, 86)
            c.restoreState()
        else:
            initials = "".join(w[0] for w in name.split()[:2]).upper()
            if width(initials, 27, BOLD) > 75:
                initials = "CM"
            self.text(cx-width(initials, 27, BOLD)/2, cy-10, initials, 27, BOLD, INK)
        self.box(MARGIN, HEIGHT-241, RIGHT-MARGIN, 62, "#29212D", 12)
        for i, (caption, total) in enumerate(metrics):
            x = MARGIN+19+i*(RIGHT-MARGIN)/4
            if i:
                self.box(x-19, HEIGHT-226, .65, 32, "#584554")
            self.text(x, HEIGHT-209, str(total), 19, BOLD, "#FF86B5")
            self.text(x, HEIGHT-225, caption, 8, BOLD, "#FFF2F7")
        self.y = HEIGHT-261

    def roadmap(self, plan, tasks):
        self.need(105)
        self.subhead(plan["title"])
        self.block(plan["description"])
        self.pair("Target role", plan["target_role"])
        unit = "week" if plan["duration_weeks"] == 1 else "weeks"
        self.pair("Schedule", f'{plan["duration_weeks"]} {unit}   /   {plan["daily_minutes"]} min per day'
                  f'   /   {plan["difficulty"].title()}   /   {plan["status"].title()}')
        self.pair("Plan dates", f'Created {date(plan["created_at"])}   /   Updated {date(plan["updated_at"])}')
        self.details(plan["analysis_snapshot"])
        self.pair("Existing skills", ", ".join(plan["existing_skills"]))
        self.pair("Skills to build", ", ".join(plan["missing_skills"]))
        if not tasks:
            return
        done = sum(bool(t["completed_at"]) for t in tasks)
        self.need(120)
        self.text(MARGIN, self.y-3, f"{done} of {len(tasks)} tasks complete", 9, BOLD, INK)
        self.box(MARGIN+160, self.y-3, RIGHT-MARGIN-160, 6, BLUSH, 3)
        if done:
            self.box(MARGIN+160, self.y-3, (RIGHT-MARGIN-160)*done/len(tasks), 6, PINK, 3)
        self.y -= 29
        for week, entries in groupby(tasks, lambda t: t["week_number"]):
            self.need(87)
            self.box(MARGIN, self.y-7, RIGHT-MARGIN, 23, INK, 5)
            self.text(MARGIN+10, self.y, f"WEEK   {week:02}", 9, BOLD, "#FF93BF")
            self.y -= 26
            for task in entries:
                self.need(58)
                finished = task["completed_at"]
                self.box(MARGIN, self.y-2, 7, 7, PINK if finished else "#D4CBD3", 3)
                self.block(task["title"], MARGIN+16, 10, BOLD, INK, 1)
                status = "Completed "+date(finished) if finished else "Pending"
                self.block(f'{status}   /   {task["estimated_minutes"]} min   /   '
                           f'{task["skill"]}   /   {task["task_type"].title()}',
                           MARGIN+16, 8.5, BOLD, ROSE, 2)
                self.block(task["description"], MARGIN+16, 9.5, after=1)
                self.block("Outcome: "+task["learning_outcome"], MARGIN+16, 9, color=MUTED, after=2)
                for resource in task["resources"]:
                    self.block(f'{resource.get("title", "Resource")}   /   {resource.get("url", "")}',
                               MARGIN+16, 8, color=ROSE, after=1)
                self.y -= 10


def render_report(data, jobs):
    stream = BytesIO()
    pdf = Report(stream)
    account = data["account"]
    settings = (data["account_settings"] or [{}])[0]
    profile = (data["candidate_profiles"] or [{}])[0]
    resume = (data["confirmed_resumes"] or [{}])[0].get("content") or {}
    name = next((str(x).strip() for x in (settings.get("display_name"), profile.get("full_name"),
                resume.get("full_name"), account["email"].split("@")[0]) if x and str(x).strip()), "Member")
    skills = resume.get("skills", [])
    tasks = defaultdict(list)
    for task in sorted(data["roadmap_tasks"], key=lambda t: (t["week_number"], t["task_order"])):
        tasks[task["roadmap_id"]].append(task)
    pdf.masthead(name, profile.get("target_role"), settings.get("photo"), [
        ("SKILLS", len(skills)), ("SAVED JOBS", len(data["saved_jobs"])),
        ("LEARNING PLANS", len(data["learning_roadmaps"])),
        ("TASKS DONE", sum(bool(t["completed_at"]) for t in data["roadmap_tasks"])),
    ])
    pdf.section("Personal details")
    pdf.pair("Account email", account["email"])
    pdf.pair("Member since", account["created_at"])
    pdf.pair("Display name", settings.get("display_name"))
    pdf.pair("Full name", profile.get("full_name") or resume.get("full_name"))
    pdf.pair("Target role", profile.get("target_role"))
    pdf.pair("Preferred location", profile.get("preferred_location"))

    if resume:
        pdf.section("Résumé")
        if resume.get("full_name") != profile.get("full_name") and profile.get("full_name"):
            pdf.pair("Name on résumé", resume.get("full_name"))
        if resume.get("email") != account["email"]:
            pdf.pair("Contact email", resume.get("email"))
        if skills:
            pdf.chips(skills)
        for key in ("experience", "projects", "education", "certifications"):
            if resume.get(key):
                pdf.subhead(label(key))
                for item in resume[key]:
                    pdf.need(20)
                    pdf.box(MARGIN, pdf.y+2, 5, 5, PINK, 2)
                    pdf.block(item, MARGIN+14)

    preferences = profile.get("matching_preferences") or {}
    if any(preferences.values()) or any(r["filters"] for r in data["assistant_saved_searches"]):
        pdf.section("Job preferences")
        pdf.details(preferences)
        for saved in data["assistant_saved_searches"]:
            pdf.subhead("Saved search")
            pdf.details(saved["filters"])

    def listing(job_id, note):
        job = jobs.get(job_id)
        pdf.need(42)
        pdf.block(job.title if job else "Listing reference "+job_id, font=BOLD, color=INK, after=1)
        pdf.block("   /   ".join(filter(None, [job.company if job else "", job.location if job else "", note])),
                  size=9, color=MUTED, after=10)

    if data["saved_jobs"]:
        pdf.section("Saved jobs")
        for row in sorted(data["saved_jobs"], key=lambda r: r["saved_at"], reverse=True):
            listing(row["job_id"], "Saved "+date(row["saved_at"]))
    if data["job_feedback"]:
        pdf.section("Job feedback")
        for row in data["job_feedback"]:
            vote = "Helpful" if row["vote"] == 1 else "Not helpful"
            listing(row["job_id"], f'{vote}   /   {date(row["updated_at"])}')
            if row["roles"]:
                pdf.pair("Roles", ", ".join(row["roles"]))
    for row in data["job_search_interest"]:
        if row["job_ids"]:
            pdf.section("Recent search results")
            for job_id in row["job_ids"]:
                listing(job_id, date(row["searched_at"]))

    if data["learning_roadmaps"]:
        pdf.section("Learning progress", minimum=150)
        for plan in data["learning_roadmaps"]:
            pdf.roadmap(plan, tasks[plan["id"]])
    for row in data["roadmap_previews"]:
        if row["payload"]:
            pdf.section("Learning plan draft")
            pdf.pair("Created", row["created_at"])
            pdf.pair("Expires", row["expires_at"])
            pdf.details(row["payload"])

    history = profile.get("preference_history") or []
    if history:
        pdf.section("Preference history")
        for entry in history:
            pdf.details(entry)

    pdf.section("Privacy and permissions", minimum=150)
    pdf.pair("Signup notice", account["signup_notice"] or "No version recorded")
    pdf.pair("Google Gemini", {True: "Allowed", False: "Off", None: "Off (no choice recorded)"}[account["ai_allowed"]])
    pdf.pair("AI notice", account["ai_notice"])
    pdf.pair("Choice updated", account["ai_changed_at"])
    for embedding in data["resume_embeddings"]:
        pdf.pair("Résumé embedding", f'{embedding["model"]}   /   {len(embedding["embedding"])} dimensions')
    pdf.c.save()
    return stream.getvalue()
