# Candidate Short Summary — data flow and duplicate-work audit

Handoff notes for the shortlist **Candidate Short Summary** section (browser, print, PDF).

## Report open (read-only)

1. User opens shortlist report → `resolveShortlistReportCandidates` (candidate list GET only).
2. `buildShortlistStatusReportModel` → `mapCandidateToReportRow` per candidate.
3. UI: `buildShortlistReportCandidateSummaryContent` → `ShortlistReportCandidateSummaryBody`.

**Does not run at report time:** resume PDF/text extraction, `resume_raw_text` generation, `candidate_short_summary` / project extraction, Gemini for short summary.

Frontend parsing at report time is **formatting only** (e.g. `parseProjectsFromShortSummary` on persisted `short_summary`).

## Field sources (no new DB fields)

| UI | API / persisted source |
|----|-------------------------|
| Role / Current Role | `current_title`, `current_company` |
| Years of Experience | `years_of_experience` |
| Core Skills | `skills` → `coreSkills` (comma-separated in UI) |
| Projects | `short_summary` tail `Notable projects include …` |

## Persist time (candidate create/update)

1. `create_candidate` / `update_candidate` in `candidate_service.py`.
2. If resume present/changed: **one** `extract_and_persist_resume_raw_text` (file parse only when `resume_raw_text` empty).
3. **One** `dispatch_refresh_candidate_short_summary` on `transaction.on_commit` (sync `refresh_candidate_short_summary`).

Per refresh: at most **one** Gemini call for summary (if configured); rules project extraction via `build_rules_summary_projects` (once on rules path, or once merged after AI).

## Not duplicate summary generation

- ATS LLM scoring uses separate Gemini calls and does not refresh `short_summary`.
- `refresh_candidate_short_summary_task` (Celery) is not wired from create/update; live path is `dispatch_*` on commit.
- Fetching candidates for the report is normal read traffic, not regeneration.

## Related files

- Frontend: `shortlistReport.ts`, `ShortlistReportCandidateSummarySection.tsx`, `ShortlistReportCandidateSummaryBody.tsx`
- Backend: `candidate_short_summary.py`, `candidate_service.py`, `ats/text_sources.py`
