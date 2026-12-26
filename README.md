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
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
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

## Production configuration

Use separate settings for the website and API. The templates contain no working credentials. Keep real values in the hosting dashboards or an ignored local `.env.production` file.

| Service | Template | Values to supply |
|---|---|---|
| Frontend on Vercel | [Website variables](infra/vercel.env.example) | Set `API_ORIGIN` to the public HTTPS address of FastAPI, without a path. |
| Backend on Railway | [Backend variables](infra/railway.env.example) | Replace `FRONTEND_ORIGIN` with the public website origin. Supply PostgreSQL credentials, a fresh random JWT secret of at least 32 bytes, a Gemini key and one email provider. |

Set `APP_ENV=production` in the hosting dashboard. The production API checks its settings at startup, skips local `.env` loading and leaves scheduled AI work to a separate worker.

### Production permissions and privacy

Read the [production review](docs/production-review.md) before launch. The production template starts with an empty feed list and AI disabled. Configure the same approvals on every importer, API replica and worker. Keep the worker stopped until approval.

### Background worker and usage limits

The repository-root Vercel deployment uses three daily schedules in `vercel.json`. Set a random production-only `CRON_SECRET` of at least 32 bytes in Vercel. Redeploy after changing variables.

| UTC hour | Endpoint | Purpose |
|---|---|---|
| 23 | `/api/cron/collect` | Refresh employer feeds in `APPROVED_JOB_SOURCES`. No Gemini calls. |
| 01 | `/api/cron/rules` | Prepare matching criteria for eligible listings. |
| 03 | `/api/cron/embeddings` | Index listings, prioritizing match-ready jobs. |

Collection supports configured India boards, Arbeitnow regions and Lever slugs. Only explicitly approved sources run. A complete nonempty snapshot updates existing IDs, adds new IDs and closes missing jobs for that source. Empty or invalid snapshots preserve the previous catalogue for review. Check Vercel logs and `jobs.last_seen` by source. A 503 on one feed can coexist with successful updates on others.

The two AI schedules require approved Gemini settings, positive budgets and both daily attempt limits. Check `preparation_attempts` for outcomes.

The standalone service below is an alternative for Railway. Run only one scheduler.

After migrating the schema, deploy a separate background service from the same repository root. Give it the same database, Gemini key, daily AI budgets and job settings as the API. Set `APP_ENV=production`, use one replica and run `python -m backend.preparation_worker --serve`. It needs no public domain, HTTP health check, email or JWT secrets. Use `python -m backend.preparation_worker --report` with the same environment to check coverage and estimated spend.

The [production template](infra/railway.env.example) uses these starting values.

| Limit | Scope |
|---|---|
| 90 requests per minute | Per signed account, or per peer for anonymous traffic |
| 15 authentication requests per minute | Per peer across authentication POSTs |
| 5 attempts per minute | Per email across login, signup codes, registration and forgot-password requests |
| 10 Gemini calls per minute | Per account, including retries and assistant tool turns |
| $1 estimated total per UTC day | Includes up to $0.25 for background and manual jobs |
| 10 rule and 30 embedding attempts per UTC day | Worker checks every five minutes, up to three rules and six embeddings per cycle |

Limits use fixed windows in PostgreSQL. A blocked request receives HTTP 429 and a `Retry-After` header. Configure trusted proxy handling before public traffic so unrelated visitors do not share one proxy address. Health checks are exempt. Local development keeps its old behavior unless you set `ENABLE_LIMITS=1` after migrating the local database.

Set `AI_DAILY_CENTS` and `AI_WORKER_DAILY_CENTS` consistently on both services. Missing or zero budgets block those calls. The [usage code](backend/usage.py) reserves estimated input and maximum output costs before each call, then adjusts for reported tokens. Missing usage or failed requests retain the reservation. An expensive request may be declined before the balance reaches zero. Review [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) whenever rates or models change. These estimates cover only calls through this application. Set provider-side spending controls separately.

### Account emails

- The production template selects `EMAIL_PROVIDER=resend` over HTTPS. Use a [verified sender domain](https://resend.com/docs/dashboard/domains/introduction) for `EMAIL_FROM` and a sending-only `RESEND_API_KEY`. Leave link tracking disabled for account emails.
- To keep SMTP on a host that [supports outbound SMTP](https://docs.railway.com/networking/outbound-networking), use the alternative SMTP block in the backend template. Port 587 uses STARTTLS and 465 uses TLS from the start. Local development defaults to SMTP.
- Signup uses a six-digit code valid for ten minutes. Password resets use a single-use link valid for fifteen minutes. The backend sends users to `FRONTEND_ORIGIN/reset-password#token=…`. The website reads the token, clears it from the address bar and submits it to the API with the new password.

To check a filled-in copy of the backend template offline, run the following from the repository root. This checks configuration only and sends no email.

```powershell
.\.venv\Scripts\python.exe -m backend.config --file .env.production
```

After deployment, test with an inbox you control. Register using the emailed code, request a reset, verify the link opens your website and confirm only the new password works. A successful API response alone does not confirm delivery.

### Database migrations on Neon

For future releases, use the [direct connection](https://neon.com/docs/connect/connection-pooling) for the intended project, branch and database. Copy the database settings from Neon into an ignored `.env.production` file with `APP_ENV=production`. If the API uses a pooled host, supply the direct hostname as `POSTGRES_DIRECT_HOST`. Use a migration role with permission to create tables and enable the vector extension.

```powershell
.\.venv\Scripts\python.exe -m backend.migrate_cloud --file .env.production
```

In a hosting environment with the settings already injected, run `python -m backend.migrate_cloud` once before starting the API. The command verifies the TLS certificate, applies pending Alembic revisions and checks the schema, vector dimensions and cosine distance before committing. It does not import local data. A new database needs a separate job import.

### Production API routing

1. Build the FastAPI service from the repository root with Python 3.14 and `python -m pip install -r requirements.txt`. Apply the database migrations above, then start with `python -m uvicorn backend.main:app --host 0.0.0.0 --port "$PORT" --no-access-log` in a shell that expands the service port. Configure redacted request logging at the proxy.
2. In Vercel, set the project root to `frontend` and set `API_ORIGIN` to the public HTTPS origin of the API, for example `https://your-service.up.railway.app`. Omit the `/api` path. Use a separate backend for preview deployments. Redeploy the frontend after changing the origin.
3. On the backend set `FRONTEND_ORIGIN` to the public website origin so password reset emails open the correct site. Keep database, SMTP, JWT and Gemini secrets on the backend.
4. Check `/api/health/live` and `/api/health/ready` on the deployed website. Expect JSON with `alive` and `ready` respectively. Open `/login` directly and refresh it to check React routing.

The [Vercel configuration](frontend/vercel.mjs) forwards `/api/jobs/search` to `/jobs/search` on FastAPI. Local development still uses the [Vite proxy](frontend/vite.config.ts). A standalone copy of `dist` requires equivalent server routing.

## Verification

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py"
Set-Location frontend
npm.cmd run lint
npm.cmd run build
```

The offline tests cover eligibility, job locations, board imports and preparation. A working SMTP account and model access are needed to exercise the live email and AI flows.
