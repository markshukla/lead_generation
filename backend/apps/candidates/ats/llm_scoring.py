import json
import logging
from typing import Any

from apps.candidates.ats import errors as ats_errors
from core.ai.gemini_client import (
    GeminiCallError,
    configure_gemini_api,
    generate_json_content,
    is_model_not_found_error,
)

logger = logging.getLogger(__name__)


def classify_gemini_exception(exc: Exception) -> str:
    """Map Gemini / network exceptions to stable ATS error codes."""
    msg = str(exc).lower()
    type_name = type(exc).__name__.lower()

    if "api key" in msg or "api_key" in msg or "permission" in msg or "401" in msg:
        return ats_errors.GEMINI_AUTH_FAILED
    if is_model_not_found_error(exc):
        return ats_errors.GEMINI_MODEL_UNAVAILABLE
    if "429" in msg or "rate" in msg or "quota" in msg or "resourceexhausted" in type_name:
        return ats_errors.GEMINI_RATE_LIMIT
    if "timeout" in msg or "timed out" in msg or "deadline" in msg:
        return ats_errors.GEMINI_TIMEOUT
    if "500" in msg or "503" in msg or "internal" in msg:
        return ats_errors.GEMINI_INTERNAL_ERROR
    return ats_errors.GEMINI_INTERNAL_ERROR


class GeminiScoringService:
    def build_prompt(self, resume_text: str, jd_text: str) -> str:
        return f"""You are an expert ATS (Applicant Tracking System) and HR resume analyzer.

Your task is to:
1. Analyze the provided RESUME against the JOB DESCRIPTION (JD)
2. Calculate a matching score from 0-100 based on how well the resume matches the JD
3. Provide specific gaps, missing keywords, and actionable improvements.

**SCORING CRITERIA:**
- Salary (15%): Does the candidate's expected salary align with the budget/CTC?
- Location (10%): Does the candidate's location align with the job location?
- Experience (20%): Does the total years of experience meet the requirement?
- Notice Period (5%): Can the candidate join within the required timeframe?
- Optional Skills (10%): Does the candidate possess the nice-to-have skills?
- Mandatory Skills (30%): Does the candidate possess the non-negotiable required skills?
- Work from Office (5%): Is the candidate willing/able to work from the office if required?
- Permanent Employee (5%): Does the candidate's profile suit a permanent role vs contract?

OUTPUT FORMAT (JSON ONLY):
Return ONLY a valid JSON object matching this structure EXACTLY (no markdown, no prose):
{{
  "score": <number between 0-100>,
  "subScores": {{
    "salary": <0-15 integer>,
    "location": <0-10 integer>,
    "experience": <0-20 integer>,
    "noticePeriod": <0-5 integer>,
    "optionalSkills": <0-10 integer>,
    "mandatorySkills": <0-30 integer>,
    "workFromOffice": <0-5 integer>,
    "permanentEmployee": <0-5 integer>
  }},
  "gaps": [<array of strings describing key missing requirements>],
  "missingKeywords": [<array of specific technical terms/tools missing>],
  "improvements": [<array of strings for resume improvement>],
  "matchReason": "<brief summary of why this score was given>"
}}

Job Description:
```
{jd_text}
```

Resume:
```
{resume_text}
```
"""

    def score_resume_against_jd(
        self,
        resume_text: str,
        jd_text: str,
        *,
        candidate_id: int | None = None,
        job_id: int | None = None,
    ) -> dict[str, Any]:
        """
        Score resume against JD via Gemini with automatic model fallback.
        """
        if not configure_gemini_api():
            logger.error(
                "ats_gemini_api_key_missing",
                extra={"candidate_id": candidate_id, "job_id": job_id},
            )
            return ats_errors.build_ats_error_feedback(
                ats_errors.GEMINI_API_KEY_MISSING,
                candidate_id=candidate_id,
                job_id=job_id,
            )

        if not resume_text or not jd_text:
            logger.warning(
                "ats_gemini_missing_input candidate_id=%s job_id=%s resume_len=%s jd_len=%s",
                candidate_id,
                job_id,
                len(resume_text or ""),
                len(jd_text or ""),
            )
            return ats_errors.build_ats_error_feedback(
                ats_errors.ATS_SCORING_FAILED,
                candidate_id=candidate_id,
                job_id=job_id,
                message_override="Resume or job description text was empty before AI scoring.",
            )

        prompt = self.build_prompt(resume_text, jd_text)
        log_context = {
            "candidate_id": candidate_id,
            "job_id": job_id,
            "resume_len": len(resume_text),
            "jd_len": len(jd_text),
        }

        try:
            result = generate_json_content(prompt, temperature=0.0, log_context=log_context)
            feedback = json.loads(result.text)
        except json.JSONDecodeError as exc:
            preview = result.text[:300] if "result" in locals() else ""
            model_name = result.model_name if "result" in locals() else "?"
            logger.error(
                "ats_gemini_json_error model=%s candidate_id=%s job_id=%s error=%s",
                model_name,
                candidate_id,
                job_id,
                exc,
            )
            return ats_errors.build_ats_error_feedback(
                ats_errors.GEMINI_INVALID_RESPONSE,
                candidate_id=candidate_id,
                job_id=job_id,
                details={"parse_error": str(exc), "response_preview": preview},
            )
        except GeminiCallError as exc:
            last_exception = exc.last_exception or exc
            code = classify_gemini_exception(last_exception)
            logger.exception(
                "ats_gemini_error candidate_id=%s job_id=%s code=%s models_tried=%s error=%s",
                candidate_id,
                job_id,
                code,
                exc.models_tried,
                last_exception,
            )
            return ats_errors.build_ats_error_feedback(
                code,
                candidate_id=candidate_id,
                job_id=job_id,
                details={
                    "exception_type": type(last_exception).__name__,
                    "exception_message": str(last_exception),
                    "models_tried": exc.models_tried,
                },
            )

        if "score" not in feedback:
            logger.error(
                "ats_gemini_invalid_response model=%s candidate_id=%s job_id=%s response=%s",
                result.model_name,
                candidate_id,
                job_id,
                result.text[:500],
            )
            return ats_errors.build_ats_error_feedback(
                ats_errors.GEMINI_INVALID_RESPONSE,
                candidate_id=candidate_id,
                job_id=job_id,
                details={"response_preview": result.text[:300]},
            )

        logger.info(
            "ats_gemini_success model=%s candidate_id=%s job_id=%s base_score=%s",
            result.model_name,
            candidate_id,
            job_id,
            feedback.get("score"),
        )
        return feedback


llm_scoring_service = GeminiScoringService()