# CareerMatchAI

**Which jobs fit my résumé, what evidence supports the match, and what should I learn next?** CareerMatchAI connects those three decisions in one job search workspace.

[View the seven-page product tour (PDF)](docs/CareerMatchAI.pdf) · [Explore the implementation](#engineering-highlights) · [Run locally](#run-locally)

![CareerMatchAI homepage showing a sample job match and the next skill to practice](docs/demo/home.jpg)

## One candidate, one role, one learning plan

Avery built an order tracking API and wants a backend role in Bengaluru. The screenshots below show the running React interface with fictional candidates, openings, scores and assistant responses. Select any image for the full-size view.

| 01 · Review the résumé | 02 · Discover openings |
| --- | --- |
| [![Editable résumé and live preview](docs/demo/resume.jpg)](docs/demo/resume.jpg) | [![Winter theme showing job search results in India](docs/demo/discovery.jpg)](docs/demo/discovery.jpg) |
| Review the PDF extraction, correct details and confirm the version used for matching. | Search by keywords or meaning. Filter by employer, location and employment type. |

### Why did this role rank highly?

Open **How this matches your résumé**. The Cedar Labs role asks for Python and PostgreSQL. The app points to Avery’s FastAPI project and calls out the missing Redis evidence. The candidate can give feedback on the recommendation without changing the underlying alignment score.

[![Expanded match showing the supporting résumé excerpt and the Redis requirement without evidence](docs/demo/matches.jpg)](docs/demo/matches.jpg)

| 03 · Inspect the skill gaps | 04 · Ask for a practical exercise |
| --- | --- |
| [![Skill gap analysis showing six supported criteria out of eight](docs/demo/skill-gap.jpg)](docs/demo/skill-gap.jpg) | [![Career assistant suggesting Redis caching and a benchmark](docs/demo/assistant.jpg)](docs/demo/assistant.jpg) |
| Six of eight criteria have supporting evidence. Coverage counts each equally. Alignment weights the evidence. | The assistant suggests caching order lookups, testing invalidation and measuring response times. |

### Turn the gap into a weekly plan

Choose a target job, starting level, daily study time and duration. Each checkpoint on the mountain opens a week of tasks. The trail reflects partial progress and updates when a task is completed or reopened.

[![Six-week backend engineering roadmap with seven of eighteen tasks completed](docs/demo/roadmap.jpg)](docs/demo/roadmap.jpg)

[See the saved jobs workspace](docs/demo/saved-jobs.jpg) to compare a shortlist and revisit the original postings.

## Engineering highlights

| Decision | Implementation |
| --- | --- |
| Separate discovery from eligibility | [Search](backend/job_search.py) combines PostgreSQL full-text ranking and cosine distance over 768-dimensional pgvector embeddings using reciprocal rank fusion. [Eligibility](backend/eligibility.py) evaluates mandatory conditions separately. Unresolved requirements can be sent to the candidate for confirmation. |
| Make recommendations inspectable | [Matching](backend/eligibility.py) weighs evidence from experience, projects, certifications, education and skills differently. [Gap analysis](backend/skill_gap.py) separates missing evidence from mandatory checks. |
| Prioritize useful background work | The [preparation worker](backend/preparation_worker.py) uses recent searches and target roles to prioritize listings. It tracks attempts and applies daily budgets to rule extraction and embedding work. |
| Give candidates control over AI changes | The [assistant](backend/assistant_chat.py) calls application tools. [Preference changes](backend/preference_engine.py) have a confirmation step and undo history. |
| Keep plans resumable | [Plan generation](backend/roadmap_engine.py) validates structured output. [Storage](backend/roadmap_storage.py) saves plans and task states. The [React trail](frontend/src/TrailMap.tsx) derives each checkpoint from the tasks in that week. |

**Stack** · React, TypeScript, Vite, Python, FastAPI, SQLAlchemy, Alembic, PostgreSQL, pgvector, Gemini and Docker Compose.

## Run locally

The following PowerShell commands start the development environment. The project uses Python 3.14, Node.js 22 and Docker Compose. Run from the repository root.

### 1. Install dependencies

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt pgvector==0.5.1 pypdf==7.2.0 python-multipart==0.0.34
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

### 2. Configure the local environment

- In `.env`, set the PostgreSQL credentials and a random `JWT_SECRET` of at least 32 bytes. Keep the file private.
- Set the SMTP fields for email verification and password recovery. Add `FRONTEND_ORIGIN=http://127.0.0.1:5173` for reset links.
- Set `GEMINI_API_KEY` for model-backed features. Set `JOB_PREP_DAILY_LIMIT=0` and `JOB_EMBED_DAILY_LIMIT=0` to disable automatic model calls during local setup. Interactive AI actions can still use API quota.

### 3. Start PostgreSQL and the API

```powershell
docker compose up -d --wait db
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload
```

### 4. Start the website in another PowerShell window

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Open the [website](http://127.0.0.1:5173), [API documentation](http://127.0.0.1:8000/docs) or [readiness check](http://127.0.0.1:8000/health/ready). The homepage includes a sample plan. A new database starts without live jobs.

<details>
<summary>Import employer listings and inspect catalogue coverage</summary>

Run from the repository root. The first command fetches employer postings and writes them to the configured database.

```powershell
.\.venv\Scripts\python.exe -m backend.import_india
.\.venv\Scripts\python.exe -m backend.preparation_worker --report
```

Keyword search can show new listings before semantic indexing or eligibility preparation finishes. Set positive daily limits and restart the API to enable background preparation. Job collection runs separately. See [optional board connectors and limitations](backend/BOARD_IMPORTS.md) before using third-party sources.

</details>

## Verification

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py"
Set-Location frontend
npm.cmd run lint
npm.cmd run build
```

The offline tests cover eligibility, job locations, board imports and preparation. A working SMTP account and model access are needed to exercise the live email and AI flows.
