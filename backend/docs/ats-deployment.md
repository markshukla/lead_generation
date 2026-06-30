# ATS Deployment

## Overview

The ATS backend stores:

- `candidate_job_corelation.ats_score` — job match score **0–100** (scoring version `v2`)
- `candidate_job_corelation.ats_feedback` — criterion breakdown JSON

Job-match scores are persisted on candidate–job links only. Profile preview (`POST /score/`) returns a stateless `ats_profile` payload and does not write to the database.

## Scoring model (v2 job match)

| Criterion | Weight |
|-----------|--------|
| Mandatory skills | 30 |
| Optional skills | 10 |
| Experience | 20 |
| Salary / budget | 15 |
| Location | 10 |
| Notice period | 5 |
| Work from office | 5 |
| Permanent employee | 5 |

**Total: 100 points.** No 110→100 normalization; final score is the direct sum (with mandatory-skill caps when configured).

## Module layout

```
apps/candidates/ats/
├── __init__.py      # Public exports
├── config.py        # Weights, thresholds, keywords, business rules
├── constants.py     # Version strings, scale limits, formatting
├── scoring.py       # Pure calculation engine (reads config only)
├── manager.py       # Persist, refresh, backfill writes
├── selectors.py     # Query annotations (job_ats_score on list API)
└── helpers.py       # Normalization, skill matching utilities
```

Weights, aliases, fuzzy thresholds, and normalization rules live in `apps/candidates/ats/config.py`.

Skill matching priority: exact → normalized → synonym → fuzzy (stdlib `SequenceMatcher`). Substring matching is not used for skills.

## Deploy steps

1. Deploy backend code
2. Run migrations (if not already applied):

```bash
python manage.py migrate candidates
```

3. **Re-backfill recommended** after v2 scoring changes:

```bash
python manage.py backfill_ats_scores
```

4. Restart application workers

## API endpoints

Authenticated preview (stateless):

- `POST /candidates/candidates/score/` — profile ATS
- `POST /candidates/candidates/score-jd/` — job-match ATS (0–100)

Persisted automatically on candidate create/update, job linking, and job description updates (when ATS-relevant fields change).

## List API

`GET /candidates/candidates/?best_match_job=<job_id>` returns `job_ats_score` and `job_ats_feedback`.

## Rollback

Migration is additive. Roll back code only; re-run backfill after redeploy if scores were recomputed.

## Rate limiting

Apply DRF throttling to preview endpoints if exposed beyond trusted CRM users.
