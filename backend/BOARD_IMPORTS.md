# CareerMatchAI India job searches

Production disables the JobSpy connector, including previews. The following
commands are for authorized development testing only. See the
[source review](../docs/production-review.md) before using any feed.

Run these commands in PowerShell from the MyJobs folder. The board importer uses
[JobSpy](https://pypi.org/project/python-jobspy/1.5.0/) to read public listings.
It is a third-party scraper. Check your permission to collect and display each
board's data before using it for a public service. No board account details are needed.

Install the optional connector once in a new project environment.

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-boards.txt
```

Preview up to five results per board without writing to PostgreSQL.

```powershell
.\.venv\Scripts\python.exe -m backend.import_india --query "software engineer" --location Pune --limit 5 --preview
```

Remove `--preview` to save the results of a fresh search to the existing `jobs` table.
Omit `--location` to search across India. Use `--board linkedin` or `--board naukri`
to search a single board. The limit is 1–50 per board and defaults to 10.

```powershell
.\.venv\Scripts\python.exe -m backend.import_india --query "software engineer" --location Pune --limit 5
docker compose exec -T db psql -U careermatchai -d careermatchai -c "SELECT source, count(*) AS active_jobs, max(last_seen) AS last_import FROM jobs WHERE active AND source IN ('linkedin', 'naukri') GROUP BY source;"
```

Running `backend.import_india` without any options still refreshes the company feeds.
Board searches run on demand. Imported jobs can appear in keyword search immediately.
The existing preparation worker handles matching rules and embeddings separately.

## What happens on repeat searches

- Each board's posting ID identifies one row. The same vacancy on different boards can have separate rows.
- Jobs with missing descriptions, invalid links or no India location label are skipped.
- Partial searches never mark unseen jobs as expired. This importer does not check for later closures.
- If one board fails, the other can still save results. Check each board's summary.
  For HTTP 429, wait before running another search. Some listings may be unavailable.
