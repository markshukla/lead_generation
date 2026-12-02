"""
ATS scoring error handling and structured feedback tests.
"""

from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase, override_settings

from apps.candidates.ats import errors as ats_errors
from apps.candidates.ats.scoring import calculate_job_match_ats_score
from apps.candidates.ats.text_sources import resolve_jd_text, resolve_resume_text
from apps.candidates.models import Candidate
from apps.jobs.models import JobDescription

LLM_SCORING_PATCH = "apps.candidates.ats.llm_scoring.llm_scoring_service"


class AtsErrorCatalogTests(SimpleTestCase):
    def test_all_codes_have_catalog_entries(self):
        codes = [
            ats_errors.RESUME_NOT_UPLOADED,
            ats_errors.RESUME_TEXT_EMPTY,
            ats_errors.RESUME_TEXT_EXTRACTION_FAILED,
            ats_errors.JD_NOT_UPLOADED,
            ats_errors.JD_TEXT_EMPTY,
            ats_errors.JD_TEXT_EXTRACTION_FAILED,
            ats_errors.GEMINI_API_KEY_MISSING,
            ats_errors.GEMINI_AUTH_FAILED,
            ats_errors.GEMINI_TIMEOUT,
            ats_errors.GEMINI_RATE_LIMIT,
            ats_errors.GEMINI_MODEL_UNAVAILABLE,
            ats_errors.GEMINI_INTERNAL_ERROR,
            ats_errors.GEMINI_INVALID_RESPONSE,
            ats_errors.ATS_SCORING_FAILED,
            ats_errors.DATABASE_ERROR,
        ]
        for code in codes:
            self.assertIn(code, ats_errors.ERROR_CATALOG)

    def test_build_error_feedback_shape(self):
        fb = ats_errors.build_ats_error_feedback(
            ats_errors.RESUME_TEXT_EMPTY,
            candidate_id=1,
            job_id=2,
            details={"resume_raw_text_length": 0},
        )
        self.assertEqual(fb["code"], ats_errors.RESUME_TEXT_EMPTY)
        self.assertEqual(fb["candidate_id"], 1)
        self.assertEqual(fb["job_id"], 2)
        self.assertIn("suggested_fix", fb)
        self.assertEqual(fb["raw_score"], 0)


class ResumeTextResolutionTests(SimpleTestCase):
    def test_resume_not_uploaded(self):
        candidate = Candidate(primary_email="a@example.com")
        text, code, details = resolve_resume_text(candidate)
        self.assertIsNone(text)
        self.assertEqual(code, ats_errors.RESUME_NOT_UPLOADED)
        self.assertFalse(details["resume_exists"])

    def test_resume_raw_text_used(self):
        candidate = Candidate(
            primary_email="a@example.com",
            full_name="A",
            resume_raw_text="John Doe\nPython developer",
        )
        text, code, details = resolve_resume_text(candidate)
        self.assertIn("John Doe", text or "")
        self.assertIn("Python developer", text or "")
        self.assertIsNone(code)
        self.assertEqual(details["source"], "resume_raw_text")

    @patch("apps.candidates.ats.text_sources._extract_text_from_file_field")
    def test_resume_text_empty_after_extraction(self, mock_extract):
        candidate = Candidate(primary_email="a@example.com", full_name="A")
        candidate.resume = MagicMock(name="blank.pdf")
        mock_extract.return_value = (None, "pdfplumber/pypdf", {"file_name": "blank.pdf"})
        text, code, details = resolve_resume_text(candidate)
        self.assertIsNone(text)
        self.assertEqual(code, ats_errors.RESUME_TEXT_EMPTY)
        self.assertEqual(details["source"], "resume_file_extraction")

    @patch("apps.candidates.ats.text_sources._extract_text_from_file_field")
    def test_resume_text_extraction_failed(self, mock_extract):
        candidate = Candidate(primary_email="a@example.com", full_name="A")
        candidate.resume = MagicMock(name="corrupt.pdf")
        mock_extract.return_value = (
            None,
            "pdfplumber/pypdf",
            {"file_name": "corrupt.pdf", "extraction_error": "Invalid PDF structure"},
        )
        text, code, _details = resolve_resume_text(candidate)
        self.assertIsNone(text)
        self.assertEqual(code, ats_errors.RESUME_TEXT_EXTRACTION_FAILED)


class JdTextResolutionTests(SimpleTestCase):
    def test_jd_synthesized_from_structured_fields(self):
        job = JobDescription(
            client_job_id=1,
            client_job_designation="Backend Engineer",
            mandatory_skills=["Python", "Django"],
            job_location="Bangalore",
        )
        text, code, details = resolve_jd_text(job)
        self.assertIsNone(code)
        self.assertIn("Backend Engineer", text or "")
        self.assertEqual(details["source"], "structured_fields")

    def test_jd_not_uploaded_when_empty(self):
        job = JobDescription(client_job_id=1)
        text, code, details = resolve_jd_text(job)
        self.assertIsNone(text)
        self.assertEqual(code, ats_errors.JD_NOT_UPLOADED)

    @patch("apps.candidates.ats.text_sources._extract_text_from_file_field")
    def test_jd_text_empty_after_extraction(self, mock_extract):
        job = JobDescription(client_job_id=1)
        job.jd_description = MagicMock(name="blank-jd.pdf")
        mock_extract.return_value = (None, "pdfplumber/pypdf", {"file_name": "blank-jd.pdf"})
        text, code, _details = resolve_jd_text(job)
        self.assertIsNone(text)
        self.assertEqual(code, ats_errors.JD_TEXT_EMPTY)


class AtsScoringErrorIntegrationTests(SimpleTestCase):
    def setUp(self):
        self.job = JobDescription(
            client_job_id=1,
            client_job_designation="Engineer",
            mandatory_skills=["Python"],
            job_location="Bangalore",
        )
        self.candidate = Candidate(
            primary_email="test@example.com",
            full_name="Test Candidate",
        )

    def test_missing_resume_returns_structured_error(self):
        self.candidate.full_name = ""
        score, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertEqual(score, 0)
        self.assertEqual(feedback["code"], ats_errors.RESUME_NOT_UPLOADED)
        self.assertIn("title", feedback)
        self.assertIn("suggested_fix", feedback)

    @override_settings(GEMINI_API_KEY="")
    def test_gemini_key_missing_when_text_present(self):
        self.candidate.resume_raw_text = "Experienced Python developer."
        score, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertEqual(score, 0)
        self.assertEqual(feedback["code"], ats_errors.GEMINI_API_KEY_MISSING)

    @patch(LLM_SCORING_PATCH)
    def test_llm_success_returns_score(self, mock_llm):
        mock_llm.score_resume_against_jd.return_value = {
            "score": 72,
            "subScores": {
                "mandatorySkills": 25,
                "optionalSkills": 8,
                "experience": 14,
                "salary": 10,
                "location": 8,
                "noticePeriod": 3,
                "workFromOffice": 2,
                "permanentEmployee": 2,
            },
            "gaps": [],
            "missingKeywords": [],
            "improvements": [],
            "matchReason": "Good match",
        }
        self.candidate.resume_raw_text = "Python Django developer with 5 years experience."
        score, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertGreater(score, 0)
        self.assertNotIn("code", feedback)
        self.assertEqual(feedback.get("raw_score"), score)

    @patch(LLM_SCORING_PATCH)
    def test_llm_structured_error_propagates(self, mock_llm):
        mock_llm.score_resume_against_jd.return_value = ats_errors.build_ats_error_feedback(
            ats_errors.GEMINI_RATE_LIMIT,
            candidate_id=None,
            job_id=None,
        )
        self.candidate.resume_raw_text = "Some resume text here."
        score, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertEqual(score, 0)
        self.assertEqual(feedback["code"], ats_errors.GEMINI_RATE_LIMIT)

    @patch(LLM_SCORING_PATCH)
    def test_jd_missing_returns_jd_not_uploaded(self, mock_llm):
        empty_job = JobDescription(client_job_id=99)
        self.candidate.resume_raw_text = "Python developer resume body."
        score, feedback = calculate_job_match_ats_score(self.candidate, empty_job)
        self.assertEqual(score, 0)
        self.assertEqual(feedback["code"], ats_errors.JD_NOT_UPLOADED)
        mock_llm.score_resume_against_jd.assert_not_called()


class GeminiExceptionClassificationTests(SimpleTestCase):
    def test_classify_rate_limit(self):
        from apps.candidates.ats.llm_scoring import classify_gemini_exception

        code = classify_gemini_exception(Exception("429 Resource exhausted quota"))
        self.assertEqual(code, ats_errors.GEMINI_RATE_LIMIT)

    def test_classify_model_not_found(self):
        from apps.candidates.ats.llm_scoring import classify_gemini_exception

        code = classify_gemini_exception(
            Exception("404 models/gemini-2.0-flash is not found for API version v1beta")
        )
        self.assertEqual(code, ats_errors.GEMINI_MODEL_UNAVAILABLE)

    def test_classify_auth(self):
        from apps.candidates.ats.llm_scoring import classify_gemini_exception

        code = classify_gemini_exception(Exception("401 API key not valid"))
        self.assertEqual(code, ats_errors.GEMINI_AUTH_FAILED)

    def test_classify_timeout(self):
        from apps.candidates.ats.llm_scoring import classify_gemini_exception

        code = classify_gemini_exception(Exception("Request timed out after 60s"))
        self.assertEqual(code, ats_errors.GEMINI_TIMEOUT)

    @patch("apps.candidates.ats.llm_scoring.generate_json_content")
    @patch("apps.candidates.ats.llm_scoring.configure_gemini_api", return_value=True)
    def test_gemini_timeout_returns_structured_error(self, _mock_configure, mock_generate):
        from apps.candidates.ats.llm_scoring import GeminiScoringService
        from core.ai.gemini_client import GeminiCallError

        mock_generate.side_effect = GeminiCallError(
            "timeout",
            last_exception=Exception("Deadline exceeded"),
            models_tried=["primary"],
        )
        service = GeminiScoringService()
        result = service.score_resume_against_jd("resume text", "jd text")
        self.assertEqual(result["code"], ats_errors.GEMINI_TIMEOUT)

    @patch("apps.candidates.ats.llm_scoring.generate_json_content")
    @patch("apps.candidates.ats.llm_scoring.configure_gemini_api", return_value=True)
    def test_gemini_rate_limit_returns_structured_error(self, _mock_configure, mock_generate):
        from apps.candidates.ats.llm_scoring import GeminiScoringService
        from core.ai.gemini_client import GeminiCallError

        mock_generate.side_effect = GeminiCallError(
            "quota",
            last_exception=Exception("429 quota exceeded"),
            models_tried=["primary"],
        )
        service = GeminiScoringService()
        result = service.score_resume_against_jd("resume text", "jd text")
        self.assertEqual(result["code"], ats_errors.GEMINI_RATE_LIMIT)


class ResumeStorageMissingTests(SimpleTestCase):
    @patch("apps.candidates.ats.text_sources._extract_text_from_file_field")
    def test_missing_storage_returns_extraction_failed(self, mock_extract):
        candidate = Candidate(full_name="Jane", primary_email="jane@example.com")
        candidate.resume = MagicMock(name="resumes/missing.pdf")
        mock_extract.return_value = (
            None,
            "pdfplumber/pypdf",
            {
                "file_name": "resumes/missing.pdf",
                "storage_missing": True,
                "storage_key": "resumes/missing.pdf",
            },
        )
        text, code, details = resolve_resume_text(candidate)
        self.assertIsNone(text)
        self.assertEqual(code, ats_errors.RESUME_TEXT_EXTRACTION_FAILED)
        self.assertTrue(details.get("storage_missing"))


class ResumeFileExtractionTests(SimpleTestCase):
    @patch("apps.candidates.ats.text_sources._extract_text_from_file_field")
    def test_resolve_resume_from_file_extraction(self, mock_extract):
        candidate = Candidate(full_name="Jane Doe", primary_email="jane@example.com")
        candidate.resume = MagicMock(name="resume.txt")
        mock_extract.return_value = (
            "Jane Doe\nSenior Python Engineer\nSkills: Python, Django",
            "text/plain",
            {
                "file_exists": True,
                "file_name": "resume.txt",
                "parser": "text/plain",
                "extracted_text_length": 52,
            },
        )
        text, code, details = resolve_resume_text(candidate)
        self.assertIsNone(code)
        self.assertIn("Python", text or "")
        self.assertEqual(details["source"], "resume_file_extraction")
        self.assertEqual(details["parser"], "text/plain")
