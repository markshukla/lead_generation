"""
ATS scoring unit tests, API tests, and persistence consistency checks.
"""

from decimal import Decimal
from io import BytesIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.ats.config import (
    DEFAULT_JOB_MATCH_CRITERIA,
    validate_criteria_total,
    validate_profile_criteria_total,
)
from apps.candidates.ats.constants import JOB_MATCH_TOTAL_POINTS
from apps.candidates.ats.scoring import (
    build_candidate_ats_profile,
    calculate_candidate_profile_ats_score,
)
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates.choices import CandidateJobStage
from apps.candidates.serializers import ATSScoreJDSerializer
from apps.candidates.services import candidate_service
from apps.jobs.models import JobDescription
from apps.jobs.services import job_service
from apps.leads.models.lead_model import Lead
from core.parsing.exceptions import UnsupportedDocumentError

LLM_SCORING_PATCH = "apps.candidates.ats.llm_scoring.llm_scoring_service"


class ATSScoringConfigTests(SimpleTestCase):
    def test_default_criteria_sum_to_100(self):
        validate_criteria_total()
        validate_profile_criteria_total()
        total = sum(c.weight for c in DEFAULT_JOB_MATCH_CRITERIA if c.enabled)
        self.assertEqual(total, JOB_MATCH_TOTAL_POINTS)


class ATSScoringUnitTests(SimpleTestCase):
    def setUp(self):
        self.job = JobDescription(
            client_job_id=1,
            client_job_designation="Software Engineer",
            mandatory_skills=["Python", "Django", "React"],
            optional_skills=["Docker", "AWS"],
            job_location="Bangalore",
            experience_min=2,
            experience_max=5,
            salary_min=1000000,
            salary_max=2000000,
            job_type="FULL_TIME",
        )
        self.candidate = Candidate(
            primary_email="test@example.com",
            full_name="Test Candidate",
            skills=["python", "django", "javascript"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("1500000"),
            notice_period="30 Days",
        )

    def test_build_candidate_ats_profile_shape(self):
        profile = build_candidate_ats_profile(82, {"skills": "30/30 (Present)"})
        self.assertEqual(profile["score"], 82)
        self.assertEqual(profile["version"], "v1")
        self.assertIn("calculated_at", profile)

    def test_profile_score_all_present(self):
        score, feedback = calculate_candidate_profile_ats_score(self.candidate)
        self.assertEqual(score, 100)
        self.assertEqual(feedback["skills"], "30/30 (Present)")

    # Job-match LLM scoring tests live in test_ats_scoring_errors.py


class ATSScoreJDSerializerTests(SimpleTestCase):
    @override_settings(MAX_JD_FILE_SIZE_MB=1)
    def test_rejects_oversized_jd_file(self):
        serializer = ATSScoreJDSerializer(
            data={
                "resume": SimpleUploadedFile("resume.pdf", b"%PDF-1.4\nresume", content_type="application/pdf"),
                "jd": SimpleUploadedFile("jd.pdf", b"x" * (1024 * 1024 + 1), content_type="application/pdf"),
            }
        )

        self.assertFalse(serializer.is_valid())
        self.assertIn("jd", serializer.errors)


class ATSScoringApiTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="ats@example.com", password="secret")
        self.client.force_authenticate(user=self.user)

    @patch("apps.candidates.services.resume_service.parse_resume_upload")
    def test_score_profile_requires_auth(self, mock_parse):
        mock_parse.return_value = {"fields": {"skills": ["Python"]}}
        self.client.force_authenticate(user=None)
        resume_file = BytesIO(b"dummy pdf")
        resume_file.name = "resume.pdf"
        response = self.client.post(
            "/candidates/candidates/score/",
            {"resume": resume_file},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    @patch("apps.candidates.services.resume_service.parse_resume_upload")
    def test_score_profile_success(self, mock_parse):
        mock_parse.return_value = {"fields": {"skills": ["Python"], "years_of_experience": 5}}
        resume_file = BytesIO(b"dummy pdf")
        resume_file.name = "resume.pdf"
        response = self.client.post(
            "/candidates/candidates/score/",
            {"resume": resume_file},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("ats_profile", response.data["data"])

    def test_score_jd_requires_auth(self):
        self.client.force_authenticate(user=None)
        response = self.client.post("/candidates/candidates/score-jd/", {}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    @patch("apps.candidates.services.resume_service.parse_resume_upload")
    @patch("apps.jobs.services.jd_parser.parse_job_description_upload")
    @patch(LLM_SCORING_PATCH)
    def test_score_jd_with_doc(self, mock_llm, mock_jd_parse, mock_resume_parse):
        mock_llm.score_resume_against_jd.return_value = {
            "score": 68,
            "subScores": {},
            "gaps": [],
            "missingKeywords": [],
            "improvements": [],
        }
        mock_resume_parse.return_value = {
            "fields": {"skills": ["Python"], "years_of_experience": 5},
            "raw_text": "Python developer with five years experience.",
        }
        mock_jd_parse.return_value = {
            "fields": {"mandatory_skills": ["Python"], "job_type": "FULL_TIME"},
            "raw_text": "Mandatory skills: Python\nJob type: FULL_TIME",
        }
        resume_file = BytesIO(b"dummy pdf")
        resume_file.name = "resume.pdf"
        jd_file = BytesIO(b"dummy jd")
        jd_file.name = "jd.docx"
        response = self.client.post(
            "/candidates/candidates/score-jd/",
            {"resume": resume_file, "jd": jd_file},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data["data"]
        self.assertIn("ats_score", data)
        self.assertLessEqual(float(data["ats_score"]), 100.0)

    @patch("apps.candidates.services.resume_service.parse_resume_upload")
    @patch("apps.jobs.services.jd_parser.parse_job_description_upload")
    def test_score_jd_returns_validation_error_for_unsupported_document(
        self,
        mock_jd_parse,
        mock_resume_parse,
    ):
        mock_resume_parse.return_value = {
            "fields": {"skills": ["Python"], "years_of_experience": 5},
            "raw_text": "Python developer with five years experience.",
        }
        mock_jd_parse.side_effect = UnsupportedDocumentError(
            "Unsupported job description format for autofill."
        )
        resume_file = BytesIO(b"dummy pdf")
        resume_file.name = "resume.pdf"
        jd_file = BytesIO(b"dummy jd")
        jd_file.name = "jd.docx"

        response = self.client.post(
            "/candidates/candidates/score-jd/",
            {"resume": resume_file, "jd": jd_file},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.data["error"]["fields"]["jd"],
            "Unsupported job description format for autofill.",
        )

    def test_score_jd_no_resume(self):
        response = self.client.post("/candidates/candidates/score-jd/", {}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class ATSPersistenceConsistencyTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="persist@example.com", password="secret")
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="TADA",
            last_name="Co",
            email="tada@example.com",
            company_name="TADA",
        )
        self.job = JobDescription.objects.create(
            client=self.lead,
            client_job_designation="Senior QA Engineer",
            mandatory_skills=["Python", "Selenium"],
            job_location="Bangalore",
            experience_min=2,
            experience_max=6,
            salary_max=2500000,
            job_type="FULL_TIME",
        )
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Test User",
            primary_email="candidate@example.com",
            skills=["Python"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("2000000"),
            notice_period="30 Days",
        )

    @patch(LLM_SCORING_PATCH)
    def test_link_candidate_populates_job_ats_score(self, mock_llm):
        mock_llm.score_resume_against_jd.return_value = {
            "score": 65,
            "subScores": {},
            "gaps": [],
            "missingKeywords": [],
            "improvements": [],
        }
        self.candidate.resume_raw_text = "Python Selenium QA engineer."
        self.candidate.save(update_fields=["resume_raw_text"])
        link = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=self.candidate,
            job_description_id=self.job.pk,
        )
        link.refresh_from_db()
        self.assertIsNotNone(link.ats_score)
        self.assertLessEqual(link.ats_score, Decimal("100.00"))
        self.assertEqual(link.ats_feedback.get("scoring_version"), "v2")

    @patch(LLM_SCORING_PATCH)
    def test_update_candidate_refreshes_job_link_score(self, mock_llm):
        mock_llm.score_resume_against_jd.side_effect = [
            {"score": 50, "subScores": {}, "gaps": [], "missingKeywords": [], "improvements": []},
            {"score": 80, "subScores": {}, "gaps": [], "missingKeywords": [], "improvements": []},
        ]
        self.candidate.resume_raw_text = "Python tester."
        self.candidate.save(update_fields=["resume_raw_text"])
        link = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=self.candidate,
            job_description_id=self.job.pk,
        )
        old_score = link.ats_score
        candidate_service.update_candidate(
            instance=self.candidate,
            validated_data={"skills": ["Python", "Selenium", "Pytest"]},
            user=self.user,
        )
        link.refresh_from_db()
        self.assertGreaterEqual(link.ats_score, old_score)


class ATSJobUpdateRefreshTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="jobrefresh@example.com", password="secret")
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Acme",
            last_name="Corp",
            email="acme@example.com",
            company_name="Acme",
        )
        self.job = JobDescription.objects.create(
            client=self.lead,
            client_job_designation="Senior QA Engineer",
            mandatory_skills=["Python", "Selenium"],
            job_location="Bangalore",
            experience_min=2,
            experience_max=6,
            salary_max=2500000,
            job_type="FULL_TIME",
        )
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Active Candidate",
            primary_email="active@example.com",
            skills=["Python"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("2000000"),
            notice_period="30 Days",
            resume_raw_text="Python QA engineer with automation experience.",
        )
        self.withdrawn_candidate = Candidate.objects.create(
            user=self.user,
            full_name="Withdrawn Candidate",
            primary_email="withdrawn@example.com",
            skills=["Python", "Selenium"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
        )
        self.llm_patcher = patch(LLM_SCORING_PATCH)
        self.mock_llm = self.llm_patcher.start()
        self.addCleanup(self.llm_patcher.stop)
        self.mock_llm.score_resume_against_jd.return_value = {
            "score": 50,
            "subScores": {},
            "gaps": [],
            "missingKeywords": [],
            "improvements": [],
        }
        self.active_link = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=self.candidate,
            job_description_id=self.job.pk,
        )
        self.withdrawn_link = CandidateJobCorelation.objects.create(
            candidate=self.withdrawn_candidate,
            job_description=self.job,
            client=self.lead,
            stage=CandidateJobStage.WITHDRAWN,
            ats_score=Decimal("80.00"),
            ats_feedback={"scoring_version": "v2", "mandatory_skills": "30/30"},
        )
        self.inactive_link = CandidateJobCorelation.objects.create(
            candidate=Candidate.objects.create(
                user=self.user,
                full_name="Inactive Candidate",
                primary_email="inactive@example.com",
                skills=["Python", "Selenium"],
            ),
            job_description=self.job,
            client=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            is_active=False,
            ats_score=Decimal("75.00"),
            ats_feedback={"scoring_version": "v2", "mandatory_skills": "30/30"},
        )

    def test_job_update_triggers_ats_refresh_for_active_links(self):
        self.mock_llm.score_resume_against_jd.return_value = {
            "score": 75,
            "subScores": {},
            "gaps": [],
            "missingKeywords": [],
            "improvements": [],
        }
        old_score = self.active_link.ats_score
        job_service.update_job(
            self.job,
            {"mandatory_skills": ["Python"]},
        )
        self.active_link.refresh_from_db()
        self.assertGreater(self.active_link.ats_score, old_score)

    def test_job_update_non_ats_fields_do_not_trigger_refresh(self):
        with patch(
            "apps.candidates.ats.manager.persist_job_link_ats_score"
        ) as mock_persist:
            job_service.update_job(self.job, {"tags": ["urgent"]})
            mock_persist.assert_not_called()

    def test_job_update_skips_withdrawn_and_inactive_links(self):
        withdrawn_score = self.withdrawn_link.ats_score
        withdrawn_feedback = dict(self.withdrawn_link.ats_feedback)
        inactive_score = self.inactive_link.ats_score
        inactive_feedback = dict(self.inactive_link.ats_feedback)

        job_service.update_job(
            self.job,
            {"mandatory_skills": ["Java", "Spring"]},
        )

        self.withdrawn_link.refresh_from_db()
        self.inactive_link.refresh_from_db()
        self.assertEqual(self.withdrawn_link.ats_score, withdrawn_score)
        self.assertEqual(self.withdrawn_link.ats_feedback, withdrawn_feedback)
        self.assertEqual(self.inactive_link.ats_score, inactive_score)
        self.assertEqual(self.inactive_link.ats_feedback, inactive_feedback)

    def test_job_update_same_ats_values_do_not_trigger_refresh(self):
        with patch(
            "apps.candidates.ats.manager.persist_job_link_ats_score"
        ) as mock_persist:
            job_service.update_job(
                self.job,
                {"mandatory_skills": list(self.job.mandatory_skills)},
            )
            mock_persist.assert_not_called()

    def test_job_update_experience_change_updates_score(self):
        self.mock_llm.score_resume_against_jd.return_value = {
            "score": 40,
            "subScores": {},
            "gaps": [],
            "missingKeywords": [],
            "improvements": [],
        }
        old_score = self.active_link.ats_score
        job_service.update_job(self.job, {"experience_min": 5, "experience_max": 8})
        self.active_link.refresh_from_db()
        self.assertLess(self.active_link.ats_score, old_score)
