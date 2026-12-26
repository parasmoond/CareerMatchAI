# CareerMatchAI production review

**Release decision — hold public signup and job ingestion.** These are application safeguards and operational checks. A source agreement, provider configuration and the business’s privacy commitments need independent confirmation.

## Job sources

No evidence of redistribution and AI processing rights was supplied for any feed. Keep `APPROVED_JOB_SOURCES=` empty until each specific source is reviewed. Public availability alone does not establish these rights.

| Connector | Production treatment | Evidence or open question |
|---|---|---|
| LinkedIn via JobSpy | Blocked even if listed | LinkedIn restricts automated collection. Obtain a permitted integration before implementing a replacement. [LinkedIn policy](https://www.linkedin.com/help/linkedin/answer/a1341387/prohibited-software-and-extensions) |
| Naukri via JobSpy | Blocked even if listed | The terms could not be independently verified. Obtain written permission and an authorized integration. |
| Arbeitnow | Off by default. Separate IDs `arbeitnow:europe` and `arbeitnow:uk` | The .com API terms require a link back and allow revocation. A link is in the site footer. Verify the UK host, full-text display, retention and AI use separately. [API terms, section 11](https://www.arbeitnow.com/terms/) |
| Ashby and Greenhouse | Off by default for each employer | Examples of IDs are `ashby:in:sarvam` and `greenhouse:in:capco`. Check employer and platform terms. [Ashby documentation](https://developers.ashbyhq.com/docs/public-job-posting-api) · [Greenhouse documentation](https://developers.greenhouse.io/job-board.html) |
| Lever | Off by default for each board | For example, `lever:zoox`. Check employer and platform terms. [Postings API](https://github.com/lever/postings-api) |

1. Keep the evidence privately. Record source ID, rights holder, evidence link, regions, rate and attribution requirements, refresh and deletion deadlines, approval owner, expiry and review date.
2. Approve only feeds that permit collection, storage, display, search, AI processing and derived embeddings. The switch grants all these uses together. For narrower rights, leave the feed disabled.
3. Set `APP_ENV=production` and identical comma-separated exact IDs in `APPROVED_JOB_SOURCES` for the API, worker and every manual importer. Restart all processes. Use isolated local data for development. Never point a development process at production.
4. On revocation, remove the ID and stop or restart all processes immediately. The policy hides existing listings, including saved listings, and skips processing. It does not purge the database, private plans, previews, backups or previous responses. Review derived data and follow the agreement’s removal requirements.

## Production monitoring

[Production health](https://github.com/parasmoond/CareerMatchAI/actions/workflows/monitor.yml) runs hourly at minute 17 UTC and on demand. This uses GitHub Actions runner minutes. Check the owner’s Actions notification settings and verify delivery to the on-call person. If no run appears for two hours, check Actions availability, workflow state and billing. This check cannot detect its own outage.

1. After three failed probes, inspect the failing check. Confirm the home page and static bundle, /api/health/ready, the live job catalogue and /api/health/workers. Compare the current production commit with the last good deployment. Review Vercel function errors and slow requests by route template. Keep credentials, request bodies and personal data out of tickets.
2. Daily UTC jobs run in the 23:00 hour for collection, 01:00 for rules, 03:00 for embeddings and 05:00 for cleanup. Worker health reports the latest authenticated outcome. Failed or stale (over 30 hours) runs alert. Missing history is unknown and alerts after initial rollout. Review provider outages, approvals, quota and cron authentication before retrying. A successful batch can have zero work or individual skipped records.
3. Check database availability and pool pressure on Neon. For rollback, redeploy a known good build that honors opt-out. Disable personal AI processing before rolling back to any version without the consent guard. Run the monitor again after recovery.

## User privacy

[Privacy notice](../frontend/public/privacy.html) targets adults in India. Version IN-2026-12-26 covers new registrations. Optional Gemini permission starts unset for every account. Record changes in users.ai_allowed, ai_notice and ai_changed_at. Keep backend and frontend notice versions in sync. The registration check is self-declared. It does not verify age or location.

- Account settings → Privacy and data supports AI withdrawal, password-protected access to a PDF report and permanent removal with password confirmation. The downloaded PDF is unencrypted. The same authenticated POST to /profile/privacy/export?format=json retains machine-readable data including the full embedding. The account deletion transaction uses foreign-key cascades. Never request passwords or codes for support. Verify ownership independently and provide a secure channel for large exports.
- Expired signup codes, reset digests, unsaved roadmap previews, old search interest and expired counters are targeted daily. Check cleanup health. Browser downloads, mail, logs, third parties and backups are outside that deletion transaction.
- Privacy requests and complaints go to artificialworld012@gmail.com. Assign a responsible reviewer, confirm the operator’s legal identity and contact disclosures, review Indian requirements and document response deadlines, processor agreements, international transfers and actual retention windows. Verify provider deletion and backup restore procedures, including reapplying erasures before restored records go live.
- For suspected data exposure, restrict access, preserve minimal evidence, rotate affected credentials, identify affected users and providers, and obtain immediate incident and legal review for notification duties. Record decisions and verify containment before reopening.

**Gemini is off by default in production.** Google restricts personal data in unpaid services and limits the audience and regions for API clients. Verify an active billing account on the actual API project, processing terms, permitted purpose, eligible countries and age controls. An 18+ notice alone does not verify age. Check whether a public internship service is likely to attract minors. [Gemini API terms](https://ai.google.dev/gemini-api/terms)

Only after verification, set `GEMINI_DATA_USE_APPROVED=1` on the production API and worker. This is an operator attestation. The app cannot inspect Google billing or independently verify permissions. Keep the worker stopped until then. Budgets still apply. Development can still send real data if configured with a live key.

## Security checks before public traffic

- Use separate restricted PostgreSQL runtime credentials for API and worker. Keep migration credentials separate. The read-only Neon check reported zero PUBLIC table grants and no row-level security on 18 public tables, including Alembic. Access currently depends on API ownership checks. Inspect role memberships and direct database exposure separately. Never put database credentials in the browser.
- Verify HTTPS, certificate validation, proxy trust, rate limits, request size limits and redacted logs on both hosts. Disable query-string logging for job searches. Confirm headers on the actual frontend and API. [OWASP HTTP headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html)
- Existing signup returns 409 for a registered email. This preserves the immediate sign-in prompt but reveals account membership. Decide whether to use a uniform signup response with email-only guidance before public launch. [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- Run dependency advisory scans in CI, verify backup restoration, rotate any exposed keys, test two accounts end to end and rehearse the incident response process. No external penetration test or legal clearance is implied.

## Recheck locally

Use fake data. The backend suite stubs provider calls. The production configuration command checks settings offline.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py"
.\.venv\Scripts\python.exe -m backend.config --file .env.production
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
```
