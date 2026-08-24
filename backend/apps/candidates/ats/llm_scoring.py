import json
import logging
from typing import Any

import google.generativeai as genai
from django.conf import settings

from apps.candidates.ats import errors as ats_errors

logger = logging.getLogger(__name__)


def _configure_gemini() -> str | None:
    api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    if not api_key:
        return None
    genai.configure(api_key=api_key)
    return api_key


def classify_gemini_exception(exc: Exception) -> str:
    """Map Gemini / network exceptions to stable ATS error codes."""
    msg = str(exc).lower()
    type_name = type(exc).__name__.lower()

    if "api key" in msg or "api_key" in msg or "permission" in msg or "401" in msg:
        return ats_errors.GEMINI_AUTH_FAILED
    if "429" in msg or "rate" in msg or "quota" in msg or "resourceexhausted" in type_name:
        return ats_errors.GEMINI_RATE_LIMIT
    if "timeout" in msg or "timed out" in msg or "deadline" in msg:
        return ats_errors.GEMINI_TIMEOUT
    if "500" in msg or "503" in msg or "internal" in msg:
        return ats_errors.GEMINI_INTERNAL_ERROR
    return ats_errors.GEMINI_INTERNAL_ERROR


class GeminiScoringService:
    def _get_models(self) -> list[str]:
        primary = (getattr(settings, "RESUME_LLM_MODEL", "gemini-3.5-flash-lite") or "").strip() or "gemini-3.5-flash-lite"
        fallback = (getattr(settings, "RESUME_LLM_FALLBACK_MODEL", "gemini-2.0-flash") or "").strip()
        models = [m for m in dict.fromkeys([primary, fallback]) if m]
        return models or ["gemini-3.5-flash-lite"]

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
        api_key = _configure_gemini()
        if not api_key:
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
        models_to_try = self._get_models()
        last_exception: Exception | None = None

        for model_name in models_to_try:
            try:
                logger.info(
                    "ats_gemini_request model=%s candidate_id=%s job_id=%s resume_len=%s jd_len=%s",
                    model_name,
                    candidate_id,
                    job_id,
                    len(resume_text),
                    len(jd_text),
                )
                model_inst = genai.GenerativeModel(model_name)
                response = model_inst.generate_content(
                    prompt,
                    generation_config=genai.types.GenerationConfig(
                        response_mime_type="application/json",
                        temperature=0.0,
                    ),
                )

                response_text = (response.text or "").strip()
                if response_text.startswith("```json"):
                    response_text = response_text[7:]
                    if response_text.endswith("```"):
                        response_text = response_text[:-3]
                response_text = response_text.strip()

                feedback = json.loads(response_text)
                if "score" not in feedback:
                    logger.error(
                        "ats_gemini_invalid_response model=%s candidate_id=%s job_id=%s response=%s",
                        model_name,
                        candidate_id,
                        job_id,
                        response_text[:500],
                    )
                    return ats_errors.build_ats_error_feedback(
                        ats_errors.GEMINI_INVALID_RESPONSE,
                        candidate_id=candidate_id,
                        job_id=job_id,
                        details={"response_preview": response_text[:300]},
                    )

                logger.info(
                    "ats_gemini_success model=%s candidate_id=%s job_id=%s base_score=%s",
                    model_name,
                    candidate_id,
                    job_id,
                    feedback.get("score"),
                )
                return feedback

            except json.JSONDecodeError as exc:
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
                    details={"parse_error": str(exc)},
                )
            except Exception as exc:
                last_exception = exc
                logger.warning(
                    "ats_gemini_model_failed model=%s candidate_id=%s job_id=%s error=%s; attempting next fallback...",
                    model_name,
                    candidate_id,
                    job_id,
                    exc,
                )
                continue

        if last_exception:
            code = classify_gemini_exception(last_exception)
            logger.exception(
                "ats_gemini_error candidate_id=%s job_id=%s code=%s error=%s",
                candidate_id,
                job_id,
                code,
                last_exception,
            )
            return ats_errors.build_ats_error_feedback(
                code,
                candidate_id=candidate_id,
                job_id=job_id,
                details={"exception_type": type(last_exception).__name__, "exception_message": str(last_exception)},
            )

        return ats_errors.build_ats_error_feedback(
            ats_errors.GEMINI_INTERNAL_ERROR,
            candidate_id=candidate_id,
            job_id=job_id,
        )


llm_scoring_service = GeminiScoringService()
