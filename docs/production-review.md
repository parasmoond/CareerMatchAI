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

## User privacy

[User-facing data overview](../frontend/public/privacy.html) is linked from registration, résumé import and the footer. Before launch, publish the operator identity and privacy contact, final retention periods, region-specific terms, processors and transfer information. Implement and rehearse verified access, export and deletion requests, including backups and provider records. The current UI does not delete a whole account.

| Data | Current handling | Remaining controls |
|---|---|---|
| Accounts and recovery | PostgreSQL stores password hashes and verification/reset digests. Codes expire after 10 minutes and reset links after 15 minutes. The email service receives the destination and message. | Expiration does not erase stale rows. Schedule cleanup and confirm email log retention. |
| Résumés and chat | The server parses PDF text before extraction. Gemini can receive that text, recent turns, role preferences, job details and evidence. Matching also stores an embedding. | Use synthetic data until the provider review passes. Restrict access to prompts, files and logs. |
| Profile and activity | PostgreSQL retains account photos, saved jobs, feedback, preferences, recent search result IDs and learning progress. Unsaved roadmap previews expire after 24 hours and are cleaned up on later preview creation. | Set retention and cleanup for inactive data and search interest. |
| Browser | Session storage holds the bearer token. Local storage holds theme and layout. Job requests can include a time-zone hint. | Treat script injection as a session risk. Review session revocation and device sign-out before launch. |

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
