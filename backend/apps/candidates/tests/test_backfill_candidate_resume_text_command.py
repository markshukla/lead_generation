import io
import tempfile
from unittest import mock

from django.core.files.base import ContentFile
from django.core.management import call_command
from django.test import TestCase, override_settings

from apps.candidates.models import Candidate


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix="candidate-resume-backfill-test-media-")


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
)
class BackfillCandidateResumeTextCommandTests(TestCase):
    def _create_candidate_with_resume(
        self,
        *,
        email: str,
        full_name: str,
        resume_text: str,
        resume_name: str = "resume.txt",
        resume_raw_text: str | None = None,
        years_of_experience=None,
    ) -> Candidate:
        candidate = Candidate.objects.create(
            primary_email=email,
            full_name=full_name,
            current_title="Backend Engineer",
            years_of_experience=years_of_experience,
            resume_raw_text=resume_raw_text,
        )
        candidate.resume.save(resume_name, ContentFile(resume_text.encode("utf-8")), save=True)
        return candidate

    def test_dry_run_reports_recovery_without_persisting(self):
        candidate = self._create_candidate_with_resume(
            email="dryrun@example.com",
            full_name="Dry Run Candidate",
            resume_text="Projects\nLead Generation CRM - Built APIs\nSkills\nPython",
        )

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", "--dry-run", stdout=out)

        candidate.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Dry run: yes", output)
        self.assertIn("Resume text recovered: 1", output)
        self.assertIn("Short summaries regenerated: 1", output)
        self.assertEqual(candidate.resume_raw_text, None)
        self.assertIsNone(candidate.short_summary)

    def test_valid_resume_recovers_text_and_regenerates_summary_with_projects(self):
        candidate = self._create_candidate_with_resume(
            email="projects@example.com",
            full_name="Project Candidate",
            resume_text=(
                "Professional Summary\nBackend engineer\n\n"
                "Projects\n"
                "Lead Generation CRM - Developed backend APIs for lead and candidate management.\n"
                "Technologies: Python, Django, PostgreSQL\n\n"
                "Recruitment Platform - Built recruitment and candidate-processing workflows.\n"
                "Technologies: Python, Django\n\n"
                "Skills\nPython, Django\n"
            ),
            years_of_experience=7,
        )

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", stdout=out)

        candidate.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Resume text recovered: 1", output)
        self.assertIn("Short summaries regenerated: 1", output)
        self.assertIn("Projects extracted: 1", output)
        self.assertIn("Lead Generation CRM", candidate.resume_raw_text or "")
        self.assertIn("Notable projects include", candidate.short_summary or "")
        self.assertIn("Project: Lead Generation CRM", candidate.short_summary or "")
        self.assertIn("Project: Recruitment Platform", candidate.short_summary or "")

    def test_missing_resume_file_is_skipped(self):
        candidate = self._create_candidate_with_resume(
            email="missing@example.com",
            full_name="Missing Resume",
            resume_text="Projects\nAlpha - Built platform\nSkills\nPython",
        )
        storage = candidate.resume.storage
        storage.delete(candidate.resume.name)

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", stdout=out)

        candidate.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Skipped missing stored resume: 1", output)
        self.assertEqual(candidate.resume_raw_text, None)
        self.assertIsNone(candidate.short_summary)

    @mock.patch(
        "apps.candidates.ats.text_sources._attempt_grounded_ai_recovery_from_resume_raw_text",
        return_value=(None, {"ai_recovery_attempted": True}),
    )
    @mock.patch("apps.candidates.ats.text_sources.extract_document_text")
    def test_extraction_failure_is_recorded_and_processing_continues(self, mock_extract, _mock_ai):
        first = self._create_candidate_with_resume(
            email="broken@example.com",
            full_name="Broken Resume",
            resume_text="broken content",
            resume_name="broken.txt",
        )
        healthy_body = "Skills\nPython, Django, PostgreSQL\n" + ("Experienced engineer. " * 8)
        second = self._create_candidate_with_resume(
            email="healthy@example.com",
            full_name="Healthy Resume",
            resume_text=healthy_body,
            resume_name="healthy.txt",
        )

        def side_effect(file_obj, **kwargs):
            if getattr(file_obj, "name", "").endswith("broken.txt"):
                raise Exception("boom")
            return healthy_body

        mock_extract.side_effect = side_effect

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", stdout=out)

        first.refresh_from_db()
        second.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Failed extraction: 1", output)
        self.assertIn("Resume text recovered: 1", output)
        self.assertIsNone(first.resume_raw_text)
        self.assertIn("Python", second.resume_raw_text or "")

    def test_existing_resume_raw_text_is_unchanged_by_default(self):
        candidate = self._create_candidate_with_resume(
            email="existing@example.com",
            full_name="Existing Raw Text",
            resume_text="Projects\nNew Value - Should not overwrite",
            resume_raw_text="Persisted existing raw text",
        )

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", stdout=out)

        candidate.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Skipped already populated: 1", output)
        self.assertEqual(candidate.resume_raw_text, "Persisted existing raw text")

    def test_resume_without_project_information_keeps_projects_hidden(self):
        candidate = self._create_candidate_with_resume(
            email="noprojects@example.com",
            full_name="No Projects Candidate",
            resume_text="Experience\nBuilt backend APIs for hiring workflows.\nSkills\nPython, Django",
        )

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", stdout=out)

        candidate.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Projects extracted: 0", output)
        self.assertTrue(candidate.short_summary)
        self.assertNotIn("Notable projects include", candidate.short_summary or "")

    def test_force_regenerates_summary_for_existing_raw_text_without_overwriting_it(self):
        candidate = self._create_candidate_with_resume(
            email="force@example.com",
            full_name="Force Candidate",
            resume_text="Projects\nIgnored - file should not overwrite existing raw text",
            resume_raw_text=(
                "Projects\n"
                "Project: Existing CRM | Description: Built APIs | Technologies: Python, Django\n\n"
                "Skills\nPython"
            ),
        )

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", "--force", stdout=out)

        candidate.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Resume text recovered: 0", output)
        self.assertIn("Short summaries regenerated: 1", output)
        self.assertEqual(
            candidate.resume_raw_text,
            "Projects\n"
            "Project: Existing CRM | Description: Built APIs | Technologies: Python, Django\n\n"
            "Skills\nPython",
        )
        self.assertIn("Project: Existing CRM", candidate.short_summary or "")

    def test_force_can_regenerate_summary_without_attached_resume_when_raw_text_exists(self):
        candidate = Candidate.objects.create(
            primary_email="force-no-file@example.com",
            full_name="Force Without File",
            resume_raw_text=(
                "Projects\n"
                "Project: Existing Portal | Description: Improved candidate workflows\n\n"
                "Skills\nPython"
            ),
        )

        out = io.StringIO()
        call_command("backfill_candidate_resume_text", "--force", stdout=out)

        candidate.refresh_from_db()
        output = out.getvalue()
        self.assertIn("Candidates eligible: 1", output)
        self.assertIn("Skipped no resume attached: 0", output)
        self.assertIn("Short summaries regenerated: 1", output)
        self.assertIn("Project: Existing Portal", candidate.short_summary or "")
