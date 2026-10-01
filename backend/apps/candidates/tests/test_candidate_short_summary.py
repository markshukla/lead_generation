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
    build_rules_summary_projects,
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

    def test_rules_projects_extracts_projects_section(self):
        candidate = Candidate(
            primary_email="a@example.com",
            resume_raw_text=(
                "Experience\nAcme Corp\n\nProjects\n"
                "E-commerce checkout revamp — Built checkout APIs for cart workflows\n"
                "Technologies: React, Node\n\n"
                "Internal CRM dashboard — Django\n\nSkills\nPython"
            ),
        )
        projects = build_rules_summary_projects(candidate)
        self.assertIn("Project: E-commerce checkout revamp", projects or "")
        self.assertIn("Description: Built checkout APIs for cart workflows", projects or "")
        self.assertIn("Technologies: React, Node", projects or "")
        self.assertIn("Project: Internal CRM dashboard", projects or "")

    def test_rules_projects_returns_none_without_projects_section(self):
        candidate = Candidate(
            primary_email="a@example.com",
            resume_raw_text="Experience\nBuilt backend APIs for hiring workflows.\nSkills\nPython, Django",
        )
        self.assertIsNone(build_rules_summary_projects(candidate))


class CandidateDynamicProjectExtractionTests(TestCase):
    def _projects(self, resume_raw_text: str) -> str | None:
        return build_rules_summary_projects(
            Candidate(primary_email="dynamic@example.com", resume_raw_text=resume_raw_text)
        )

    def test_major_projects_section_with_two_titles(self):
        projects = self._projects(
            "\n".join([
                "Experience",
                "",
                "Major Projects",
                "Global Retail Data Lake",
                "Processed 10+ TB/day using Azure Data Factory.",
                "Enterprise Banking Customer 360",
                "Implemented SCD Type-2 dimensions.",
                "Certifications",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Global Retail Data Lake", projects or "")
        self.assertIn("Project: Enterprise Banking Customer 360", projects or "")

    def test_achievements_projects_with_live_titles(self):
        projects = self._projects(
            "\n".join([
                "WORK EXPERIENCE",
                "",
                "ACHIEVEMENTS PROJECTS",
                "Alpha Platform | Live",
                "Built backend APIs.",
                "Beta Portal | Live",
                "Implemented workflows.",
                "CORE COMPETENCIES",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Alpha Platform", projects or "")
        self.assertIn("Project: Beta Portal", projects or "")

    def test_verb_led_pipe_live_line_uses_trailing_title(self):
        projects = self._projects(
            "\n".join([
                "ACHIEVEMENTS PROJECTS",
                "Led the development of student resource Gradpath | Live",
                "Action: Built notes and PYQ portal.",
                "Amazon Clone | Live",
                "Implemented cart workflows.",
                "CORE COMPETENCIES",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Gradpath", projects or "")
        self.assertIn("Led the development", projects or "")
        self.assertIn("Project: Amazon Clone", projects or "")

    def test_projects_slash_achievements_heading(self):
        projects = self._projects(
            "Experience\n\nProjects / Achievements\nAnalytics Dashboard — Built reporting APIs.\nEducation\n"
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Analytics Dashboard", projects or "")

    def test_multiple_projects_capped_at_three(self):
        projects = self._projects(
            "\n".join([
                "Projects",
                "One — First",
                "Two — Second",
                "Three — Third",
                "Four — Fourth",
                "Skills",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: One", projects or "")
        self.assertIn("Project: Two", projects or "")
        self.assertIn("Project: Three", projects or "")
        self.assertNotIn("Project: Four", projects or "")

    def test_lowercase_fragment_merged_not_project(self):
        projects = self._projects(
            "\n".join([
                "ACHIEVEMENTS PROJECTS",
                "Alpha Platform | Live",
                "resources",
                "and lecture materials for students.",
                "CORE COMPETENCIES",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Alpha Platform", projects or "")
        self.assertNotIn("Project: resources", projects or "")

    def test_noisy_interleaved_three_live_anchors(self):
        projects = self._projects(
            "\n".join([
                "ACHIEVEMENTS PROJECTS",
                "Led delivery of Alpha Platform | Live",
                "resources",
                "and shared materials.",
                "resource website | Impact: improved access.",
                "Beta Shop | Live",
                "Implemented checkout flows.",
                "Designed marketing Gamma Site | Live",
                "Built landing pages.",
                "CORE COMPETENCIES",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Alpha Platform", projects or "")
        self.assertIn("Project: Beta Shop", projects or "")
        self.assertIn("Project: Gamma Site", projects or "")
        self.assertNotIn("Project: resources", projects or "")
        self.assertNotIn("Project: resource website", projects or "")

    def test_select_by_confidence_not_document_order(self):
        projects = self._projects(
            "\n".join([
                "Projects",
                "notes",
                "fragments",
                "Delta App | Live",
                "Built APIs.",
                "Epsilon Tool | Live",
                "Shipped CLI.",
                "Skills",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Delta App", projects or "")
        self.assertIn("Project: Epsilon Tool", projects or "")
        self.assertNotIn("Project: notes", projects or "")

    def test_noisy_prefixed_projects_heading_three_live_anchors(self):
        projects = self._projects(
            "\n".join([
                "ACHIEVEMENTS PROJECTS",
                "Led delivery of Alpha Platform | Live",
                "resources",
                "and shared materials.",
                "branding PROJECTS",
                "Beta Shop | Live",
                "Implemented checkout flows.",
                "Personal Portfolio | Live",
                "Built landing pages.",
                "CORE COMPETENCIES",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Alpha Platform", projects or "")
        self.assertIn("Project: Beta Shop", projects or "")
        self.assertIn("Project: Personal Portfolio", projects or "")
        self.assertNotIn("Project: resources", projects or "")

    def test_financial_project_embedded_title_fallback(self):
        projects = self._projects(
            "\n".join([
                "Experience",
                "Employer",
                "",
                "Projects",
                "FINANCIAL PROJECT",
                "Built risk models for retail banking.",
                "Skills",
                "Python",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: FINANCIAL PROJECT", projects or "")

    def test_pipe_github_marker_boundary(self):
        projects = self._projects(
            "\n".join([
                "Projects",
                "Sample Repo | GitHub",
                "Open-sourced utilities.",
                "Skills",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Sample Repo", projects or "")

    def test_action_what_impact_merged_into_description(self):
        projects = self._projects(
            "\n".join([
                "Projects",
                "Portfolio Site | Live",
                "Action: Designed website | What: personal branding | Impact: improved visibility",
                "Skills",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Portfolio Site", projects or "")
        self.assertIn("Action:", projects or "")

    def test_work_experience_with_project_word_not_extracted(self):
        self.assertIsNone(
            self._projects(
                "Work Experience\nDeveloped a client project for SAP integration.\nSkills\nPython"
            )
        )

    def test_education_with_project_word_not_extracted(self):
        self.assertIsNone(
            self._projects(
                "Education\nSenior project in college on data mining.\nSkills\nPython"
            )
        )

    def test_duplicate_consecutive_lines_deduped(self):
        projects = self._projects(
            "\n".join([
                "Projects",
                "Data Platform",
                "Data Platform",
                "Built pipelines.",
                "Skills",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Data Platform", projects or "")

    def test_empty_and_malformed_resume(self):
        self.assertIsNone(self._projects(""))
        self.assertIsNone(self._projects("   "))
        self.assertIsNone(self._projects("Projects\n\nSkills\n"))

    def test_regression_pk27_shape(self):
        projects = self._projects(
            "\n".join([
                "Experience",
                "Employer",
                "",
                "PROJECTS",
                "Machine Learning Use Case",
                "Improved engagement by building a recommendation engine.",
                "Performed anomaly detection on user data.",
                "CORE COMPETENCIES",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Machine Learning Use Case", projects or "")
        self.assertIn("Description:", projects or "")

    def test_regression_pk32_shape(self):
        projects = self._projects(
            "\n".join([
                "Experience",
                "Employer",
                "",
                "Projects",
                "Enterprise Sales Analytics Platform",
                "Built 120+ ADF pipelines. Processed nearly 3 TB of daily data.",
                "Education",
            ])
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: Enterprise Sales Analytics Platform", projects or "")

    def test_strip_resume_details_wrapper(self):
        projects = self._projects(
            "Candidate Profile Overview:\nTitle: Engineer\n\nResume Details:\nProjects\n"
            "CRM Tool — Built APIs.\nSkills\n"
        )
        self.assertIsNotNone(projects)
        self.assertIn("Project: CRM Tool", projects or "")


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
    def test_refresh_merges_rules_projects_when_ai_omits_them(self, _mock_configure, mock_generate):
        self.candidate.resume_raw_text = (
            "Experience\n\nProjects\n"
            "CRM Tool — Built checkout APIs.\n\nSkills\nPython"
        )
        self.candidate.save(update_fields=["resume_raw_text"])
        mock_generate.return_value = MagicMock(
            text='{"short_summary": "Backend developer with Django experience at TechCo."}',
            model_name="test-model",
        )
        updated = refresh_candidate_short_summary(self.candidate)
        self.assertTrue(updated)
        self.candidate.refresh_from_db()
        self.assertIn("Notable projects include", self.candidate.short_summary or "")
        self.assertIn("Project: CRM Tool", self.candidate.short_summary or "")

    @patch("apps.candidates.services.candidate_short_summary.generate_json_content")
    @patch("apps.candidates.services.candidate_short_summary.configure_gemini_api", return_value=True)
    def test_refresh_uses_ai_when_available(self, _mock_configure, mock_generate):
        mock_generate.return_value = MagicMock(
            text=(
                '{"short_summary": "Backend developer with 4+ years building Django APIs at TechCo.", '
                '"summary_projects": "Payments API; Admin portal"}'
            ),
            model_name="test-model",
        )
        updated = refresh_candidate_short_summary(self.candidate)
        self.assertTrue(updated)
        self.candidate.refresh_from_db()
        self.assertIn("Django", self.candidate.short_summary or "")
        self.assertIn("Payments API", self.candidate.short_summary or "")

    def test_refresh_clears_summary_when_no_inputs(self):
        empty = Candidate.objects.create(
            primary_email="empty@example.com",
            full_name="Empty",
            short_summary="Old summary",
        )
        updated = refresh_candidate_short_summary(empty)
        self.assertFalse(updated)
        empty.refresh_from_db()
        self.assertIsNone(empty.short_summary)

    def test_rules_summary_includes_projects_in_short_summary(self):
        candidate = Candidate.objects.create(
            primary_email="proj@example.com",
            full_name="Proj User",
            current_title="Engineer",
            resume_raw_text=(
                "Experience\nAcme\n\nProjects\n"
                "Project: Lead Generation CRM | Description: Built backend APIs for lead workflows | Technologies: Python, Django\n\n"
                "Candidate ATS Platform — Resume processing automation\n"
                "Technologies: Python, PostgreSQL\n\nSkills\nPython"
            ),
        )
        refresh_candidate_short_summary(candidate, use_ai=False)
        candidate.refresh_from_db()
        self.assertIn("Notable projects include", candidate.short_summary or "")
        self.assertIn("Project: Lead Generation CRM", candidate.short_summary or "")
        self.assertIn("Description: Built backend APIs for lead workflows", candidate.short_summary or "")
        self.assertIn("Project: Candidate ATS Platform", candidate.short_summary or "")
        self.assertIn("Technologies: Python, PostgreSQL", candidate.short_summary or "")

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
            short_summary="Example summary with Mobile banking app project.",
        )
        data = CandidateListSerializer(candidate).data
        self.assertEqual(data["short_summary"], "Example summary with Mobile banking app project.")
        self.assertNotIn("summary_projects", data)
        self.assertNotIn("short_summary_source", data)
        self.assertNotIn("short_summary_generated_at", data)
