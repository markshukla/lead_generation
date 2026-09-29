"""
Tests for candidate short summary generation (Phase 1).
"""

from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.test import TestCase

from apps.candidates.models import Candidate
from apps.candidates.serializers import CandidateListSerializer
from apps.candidates.services.candidate_short_summary import (
    build_rules_short_summary,
    has_short_summary_inputs,
    refresh_candidate_short_summary,
)


class CandidateShortSummaryInputTests(TestCase):
    def test_has_inputs_from_structured_fields(self):
        candidate = Candidate(
            primary_email="a@example.com",
            current_title="Engineer",
            skills=["Python"],
        )
        self.assertTrue(has_short_summary_inputs(candidate))

    def test_has_no_inputs_when_empty(self):
        candidate = Candidate(primary_email="a@example.com", full_name="A")
        self.assertFalse(has_short_summary_inputs(candidate))


class CandidateShortSummaryRulesTests(TestCase):
    def test_rules_summary_combines_title_company_yoe_skills(self):
        candidate = Candidate(
            primary_email="a@example.com",
            full_name="Jane",
            current_title="Senior QA Engineer",
            current_company="Acme Corp",
            years_of_experience=Decimal("6.0"),
            skills=["Python", "Selenium", "API Testing"],
        )
        summary = build_rules_short_summary(candidate)
        self.assertIn("Senior QA Engineer", summary or "")
        self.assertIn("Acme Corp", summary or "")
        self.assertIn("6", summary or "")
        self.assertIn("Python", summary or "")

    def test_rules_summary_resume_snippet_when_only_resume(self):
        candidate = Candidate(
            primary_email="a@example.com",
            resume_raw_text="Lead automation engineer with CI/CD and Playwright experience.",
        )
        summary = build_rules_short_summary(candidate)
        self.assertIn("automation", (summary or "").lower())


class CandidateShortSummaryRefreshTests(TestCase):
    def setUp(self):
        self.candidate = Candidate.objects.create(
            primary_email="shortsum@example.com",
            full_name="Sam Short",
            current_title="Backend Developer",
            current_company="TechCo",
            years_of_experience=Decimal("4.5"),
            skills=["Python", "Django"],
            resume_raw_text="Built REST APIs and PostgreSQL-backed services.",
        )

    @patch("apps.candidates.services.candidate_short_summary.configure_gemini_api", return_value=False)
    def test_refresh_persists_rules_summary_when_gemini_unconfigured(self, _mock_configure):
        updated = refresh_candidate_short_summary(self.candidate)
        self.assertTrue(updated)
        self.candidate.refresh_from_db()
        self.assertTrue(self.candidate.short_summary)

    @patch("apps.candidates.services.candidate_short_summary.generate_json_content")
    @patch("apps.candidates.services.candidate_short_summary.configure_gemini_api", return_value=True)
    def test_refresh_uses_ai_when_available(self, _mock_configure, mock_generate):
        mock_generate.return_value = MagicMock(
            text='{"short_summary": "Backend developer with 4+ years building Django APIs at TechCo."}',
            model_name="test-model",
        )
        updated = refresh_candidate_short_summary(self.candidate)
        self.assertTrue(updated)
        self.candidate.refresh_from_db()
        self.assertIn("Django", self.candidate.short_summary or "")

    @patch("apps.candidates.services.candidate_short_summary.generate_json_content")
    @patch("apps.candidates.services.candidate_short_summary.configure_gemini_api", return_value=True)
    def test_refresh_falls_back_to_rules_on_ai_failure(self, _mock_configure, mock_generate):
        from core.ai.gemini_client import GeminiCallError

        mock_generate.side_effect = GeminiCallError("failed", models_tried=["m1"])
        updated = refresh_candidate_short_summary(self.candidate)
        self.assertTrue(updated)
        self.candidate.refresh_from_db()
        self.assertTrue(self.candidate.short_summary)


class CandidateShortSummarySerializerTests(TestCase):
    def test_list_serializer_exposes_short_summary(self):
        candidate = Candidate(
            primary_email="b@example.com",
            short_summary="Example summary.",
        )
        data = CandidateListSerializer(candidate).data
        self.assertEqual(data["short_summary"], "Example summary.")
        self.assertNotIn("short_summary_source", data)
        self.assertNotIn("short_summary_generated_at", data)
