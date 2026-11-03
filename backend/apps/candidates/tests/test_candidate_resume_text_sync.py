import tempfile
from unittest import mock

from django.core.files.base import ContentFile
from django.test import TestCase, override_settings

from apps.candidates.models import Candidate
from apps.candidates.services import candidate_service


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix="candidate-resume-sync-test-media-")


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
)
class CandidateResumeTextSyncTests(TestCase):
    def _txt_file(self, name: str, body: str) -> ContentFile:
        return ContentFile(body.encode("utf-8"), name=name)

    @mock.patch(
        "apps.candidates.services.candidate_short_summary.dispatch_refresh_candidate_short_summary"
    )
    def test_create_with_resume_persists_document_text(self, _mock_dispatch):
        resume_body = (
            "Projects\nAlpha Platform | Live\nBuilt APIs.\n" + ("x" * 120)
        )
        candidate = candidate_service.create_candidate(
            {
                "primary_email": "create-resume@example.com",
                "full_name": "Create Resume",
                "current_title": "Engineer",
                "resume": self._txt_file("resume-a.txt", resume_body),
            }
        )
        candidate.refresh_from_db()
        self.assertIn("Alpha Platform", candidate.resume_raw_text or "")
        self.assertNotIn("Candidate Profile Overview", candidate.resume_raw_text or "")
        self.assertIsNone(candidate.resume_ai_recovery_text)

    @mock.patch(
        "apps.candidates.services.candidate_short_summary.dispatch_refresh_candidate_short_summary"
    )
    def test_replace_resume_refreshes_raw_text(self, _mock_dispatch):
        body_a = "UniqueAlphaMarker resume content " + ("A" * 100)
        body_b = "UniqueBetaMarker resume content " + ("B" * 100)
        candidate = candidate_service.create_candidate(
            {
                "primary_email": "replace-resume@example.com",
                "full_name": "Replace Resume",
                "current_title": "Engineer",
                "resume": self._txt_file("resume-a.txt", body_a),
            }
        )
        candidate.refresh_from_db()
        self.assertIn("UniqueAlphaMarker", candidate.resume_raw_text or "")
        self.assertNotIn("UniqueBetaMarker", candidate.resume_raw_text or "")

        candidate_service.update_candidate(
            candidate,
            {"resume": self._txt_file("resume-b.txt", body_b)},
        )
        candidate.refresh_from_db()
        self.assertIn("UniqueBetaMarker", candidate.resume_raw_text or "")
        self.assertNotIn("UniqueAlphaMarker", candidate.resume_raw_text or "")

    @mock.patch(
        "apps.candidates.services.candidate_short_summary.dispatch_refresh_candidate_short_summary"
    )
    def test_remove_resume_clears_derived_text(self, _mock_dispatch):
        candidate = candidate_service.create_candidate(
            {
                "primary_email": "remove-resume@example.com",
                "full_name": "Remove Resume",
                "current_title": "Engineer",
                "resume": self._txt_file(
                    "resume.txt",
                    "Projects\nSample | Live\nDetails.\n" + ("z" * 100),
                ),
            }
        )
        candidate.refresh_from_db()
        self.assertTrue((candidate.resume_raw_text or "").strip())

        candidate_service.update_candidate(candidate, {"resume": None})
        candidate.refresh_from_db()
        self.assertFalse((candidate.resume_raw_text or "").strip())
        self.assertFalse((candidate.resume_ai_recovery_text or "").strip())

    @mock.patch(
        "apps.candidates.services.candidate_short_summary.dispatch_refresh_candidate_short_summary"
    )
    @mock.patch("apps.candidates.ats.text_sources._attempt_grounded_ai_recovery_from_resume_raw_text")
    @mock.patch(
        "apps.candidates.ats.text_sources.rules_extraction_is_sufficient",
        return_value=(False, "weak_parse"),
    )
    def test_weak_rules_persists_raw_and_uses_grounded_ai_recovery(
        self,
        _mock_rules,
        mock_grounded_ai,
        _mock_dispatch,
    ):
        from apps.candidates.ats.text_sources import (
            AI_RECOVERY_MARKER,
            complete_deferred_candidate_resume_ai_recovery,
        )

        tiny = "short"
        narrative = f"{AI_RECOVERY_MARKER}\nSkills: short"
        mock_grounded_ai.return_value = (
            narrative,
            {"ai_recovery_source": "grounded_llm_on_resume_raw_text"},
        )
        with mock.patch(
            "apps.candidates.ats.text_sources.dispatch_candidate_resume_ai_recovery",
        ):
            candidate = candidate_service.create_candidate(
                {
                    "primary_email": "ai-recovery@example.com",
                    "full_name": "AI Recovery",
                    "current_title": "Engineer",
                    "resume": self._txt_file("tiny.txt", tiny),
                }
            )
        candidate.refresh_from_db()
        self.assertEqual((candidate.resume_raw_text or "").strip(), tiny)
        self.assertNotIn("Invented", candidate.resume_raw_text or "")
        self.assertFalse((candidate.resume_ai_recovery_text or "").strip())
        complete_deferred_candidate_resume_ai_recovery(candidate, trigger="test")
        candidate.refresh_from_db()
        self.assertIn(AI_RECOVERY_MARKER, candidate.resume_ai_recovery_text or "")
        mock_grounded_ai.assert_called_once_with(tiny)

    def test_ground_fields_strips_values_not_in_resume_raw_text(self):
        from apps.candidates.ats.text_sources import ground_fields_in_resume_text

        raw = "Jane Doe\nSkills: Python, Django"
        fields = {
            "full_name": "Jane Doe",
            "current_company": "Acme Corp",
            "skills": ["Python", "Kubernetes"],
        }
        grounded = ground_fields_in_resume_text(fields, raw)
        self.assertEqual(grounded.get("full_name"), "Jane Doe")
        self.assertNotIn("current_company", grounded)
        self.assertEqual(grounded.get("skills"), ["Python"])
