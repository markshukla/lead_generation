"""
ATS scoring unit tests, API tests, and persistence consistency checks.
"""

from decimal import Decimal
from io import BytesIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase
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
    calculate_job_match_ats_score,
    calculate_job_match_ats_score_normalized,
)
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates.choices import CandidateJobStage
from apps.candidates.services import candidate_service
from apps.jobs.models import JobDescription
from apps.jobs.services import job_service
from apps.leads.models.lead_model import Lead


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

    def test_job_match_perfect_match_is_100(self):
        perfect = Candidate(
            primary_email="perfect@example.com",
            skills=["Python", "Django", "React", "Docker", "AWS"],
            current_location="Bangalore",
            years_of_experience=Decimal("4.0"),
            expected_ctc=Decimal("1800000"),
            notice_period="Immediate",
        )
        score, feedback = calculate_job_match_ats_score(perfect, self.job)
        self.assertEqual(score, 100)
        self.assertEqual(feedback["total_score"], "100/100")
        normalized, _, raw = calculate_job_match_ats_score_normalized(perfect, self.job)
        self.assertEqual(raw, 100)
        self.assertEqual(normalized, Decimal("100.00"))

    def test_job_match_zero_mandatory_capped(self):
        weak = Candidate(
            primary_email="weak@example.com",
            skills=[],
            current_location="Bangalore",
            years_of_experience=Decimal("1.0"),
            notice_period="",
        )
        score, feedback = calculate_job_match_ats_score(weak, self.job)
        self.assertLessEqual(score, 25)
        self.assertTrue(feedback["mandatory_gate_triggered"])
        self.assertEqual(feedback["mandatory_skills"], "0/30")

    def test_job_match_partial_mandatory_match(self):
        partial = Candidate(
            primary_email="partial@example.com",
            skills=["Python"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("1500000"),
            notice_period="30 Days",
        )
        score, feedback = calculate_job_match_ats_score(partial, self.job)
        self.assertEqual(feedback["mandatory_skills"], "10/30")
        self.assertLessEqual(score, 50)

    def test_job_match_salary_unknown_is_neutral(self):
        self.candidate.expected_ctc = None
        _, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertEqual(feedback["salary"], "7/15")

    def test_job_match_salary_over_budget_penalized(self):
        self.candidate.expected_ctc = Decimal("2200000")
        _, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertIn("/15", feedback["salary"])
        self.assertNotEqual(feedback["salary"], "15/15")

    def test_job_match_location_remote(self):
        self.job.job_location = "Remote, India"
        _, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertEqual(feedback["location"], "10/10")

    def test_job_match_experience_overqualified_partial(self):
        self.candidate.years_of_experience = Decimal("7.0")
        _, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertEqual(feedback["experience"], "15/20")

    def test_job_match_experience_underqualified(self):
        self.job.experience_min = 4
        self.candidate.years_of_experience = Decimal("2.0")
        _, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertEqual(feedback["experience"], "0/20")

    def test_job_match_missing_skills_feedback_denominators(self):
        self.candidate.skills = []
        score, feedback = calculate_job_match_ats_score(self.candidate, self.job)
        self.assertLessEqual(score, 25)
        self.assertEqual(feedback["mandatory_skills"], "0/30")
        self.assertEqual(feedback["optional_skills"], "0/10")

    def test_job_match_phrase_based_mandatory_skills_score_nonzero(self):
        devops_job = JobDescription(
            client_job_id=2,
            client_job_designation="Infra / DevOps Engineer position",
            mandatory_skills=[
                "DevOps Engineering",
                "Infrastructure Engineering",
                "Site Reliability Engineering (SRE)",
                "Cloud Platform Engineering",
            ],
            optional_skills=["Python, Go, or Bash scripting"],
            job_location="Bangalore",
            experience_min=2,
            experience_max=6,
            salary_max=2500000,
            job_type="FULL_TIME",
        )
        devops_candidate = Candidate(
            primary_email="devops@example.com",
            full_name="DevOps Candidate",
            skills=["AWS", "Terraform", "Prometheus"],
            current_location="Bangalore",
            years_of_experience=Decimal("4.0"),
            expected_ctc=Decimal("1800000"),
            notice_period="30 Days",
        )

        score, feedback = calculate_job_match_ats_score(devops_candidate, devops_job)
        self.assertEqual(feedback["mandatory_skills"], "22/30")
        self.assertFalse(feedback["mandatory_gate_triggered"])
        self.assertGreater(score, 25)

    def test_notice_period_15_days_gets_full_score(self):
        candidate = Candidate(
            primary_email="np15@example.com",
            skills=["Python", "Django", "React"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("1500000"),
            notice_period="15 days",
        )
        _, feedback = calculate_job_match_ats_score(candidate, self.job)
        self.assertEqual(feedback["notice_period"], "5/5")

    def test_notice_period_150_days_does_not_match_15(self):
        candidate = Candidate(
            primary_email="np150@example.com",
            skills=["Python", "Django", "React"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("1500000"),
            notice_period="150 days",
        )
        _, feedback = calculate_job_match_ats_score(candidate, self.job)
        self.assertEqual(feedback["notice_period"], "0/5")

    def test_notice_period_300_days_does_not_match_30(self):
        candidate = Candidate(
            primary_email="np300@example.com",
            skills=["Python", "Django", "React"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("1500000"),
            notice_period="300 days",
        )
        _, feedback = calculate_job_match_ats_score(candidate, self.job)
        self.assertEqual(feedback["notice_period"], "0/5")

    def test_notice_period_60_days_partial_score(self):
        candidate = Candidate(
            primary_email="np60@example.com",
            skills=["Python", "Django", "React"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
            expected_ctc=Decimal("1500000"),
            notice_period="60 days",
        )
        _, feedback = calculate_job_match_ats_score(candidate, self.job)
        self.assertEqual(feedback["notice_period"], "2/5")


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

    @patch("apps.candidates.services.resume_service.parse_resume_upload")
    @patch("apps.jobs.services.jd_parser.parse_job_description_upload")
    def test_score_jd_with_doc(self, mock_jd_parse, mock_resume_parse):
        mock_resume_parse.return_value = {"fields": {"skills": ["Python"], "years_of_experience": 5}}
        mock_jd_parse.return_value = {"fields": {"mandatory_skills": ["Python"], "job_type": "FULL_TIME"}}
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
            lead=self.lead,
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

    def test_link_candidate_populates_job_ats_score(self):
        link = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=self.candidate,
            job_description_id=self.job.pk,
        )
        link.refresh_from_db()
        self.assertIsNotNone(link.ats_score)
        self.assertLessEqual(link.ats_score, Decimal("100.00"))
        self.assertEqual(link.ats_feedback.get("scoring_version"), "v2")

    def test_update_candidate_refreshes_job_link_score(self):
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
            lead=self.lead,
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
        )
        self.withdrawn_candidate = Candidate.objects.create(
            user=self.user,
            full_name="Withdrawn Candidate",
            primary_email="withdrawn@example.com",
            skills=["Python", "Selenium"],
            current_location="Bangalore",
            years_of_experience=Decimal("3.0"),
        )
        self.active_link = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=self.candidate,
            job_description_id=self.job.pk,
        )
        self.withdrawn_link = CandidateJobCorelation.objects.create(
            candidate=self.withdrawn_candidate,
            job_description=self.job,
            lead=self.lead,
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
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            is_active=False,
            ats_score=Decimal("75.00"),
            ats_feedback={"scoring_version": "v2", "mandatory_skills": "30/30"},
        )

    def test_job_update_triggers_ats_refresh_for_active_links(self):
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
        old_score = self.active_link.ats_score
        job_service.update_job(self.job, {"experience_min": 5, "experience_max": 8})
        self.active_link.refresh_from_db()
        self.assertLess(self.active_link.ats_score, old_score)
        self.assertEqual(
            self.active_link.ats_feedback.get("experience"),
            "0/20",
        )
