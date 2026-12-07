# CareerMatchAI project progress

## December 3, 2026

The local backend supports registration, login, signed-in account lookup, and saving and loading a candidate profile. PostgreSQL stores one profile per account. Login issues a bearer token with a 15-minute lifetime.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /health/live | Check API liveness |
| GET | /health/ready | Verify database connectivity and a pgvector operation |
| POST | /auth/register | Create an account with a hashed password |
| POST | /auth/login | Verify credentials and issue an access token |
| GET | /auth/me | Return the signed-in account |
| PUT | /profile/me | Create or replace the signed-in user's profile |
| GET | /profile/me | Read the signed-in user's profile |

### Database migrations

- fd90dd579531 creates the users table with a unique email constraint.
- c8f2a79a1551 adds candidate_profiles, keyed by the owning user ID.

### Verification

Manual checks confirmed by the developer include Docker database health, pgvector 0.8.7 and cosine ordering, both API health endpoints, registration and duplicate rejection, login, and profile saving and loading in Swagger. Verified in Swagger that GET /profile/me returns the signed-in user’s profile and that saving Account B’s profile preserves Account A’s details.

### Next step

Confirm account isolation, then implement authenticated PDF resume upload and text extraction.
