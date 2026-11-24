from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone

from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.choices import CandidateJobLinkSource, CandidateJobStage, CandidateStatus
from apps.candidates.models import Candidate
from apps.companies.choices import PermissionCodename
from apps.companies.models import Company, CompanyMember, Permission, Role
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.interviews.models import InterviewQnA, ScreeningDefaultQuestions
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


class InterviewsApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="interviewer@example.com",
            password="testpass123",
        )
        self.other_user = get_user_model().objects.create_user(
            email="other-interviewer@example.com",
            password="testpass123",
        )
        self.outsider = get_user_model().objects.create_user(
            email="outsider-interviewer@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.company = Company.objects.create(name="Interview Scope Co", created_by=self.user)
        self.role = Role.objects.create(name="Interview Recruiter", company=self.company, is_editable=False)
        for code, name in (
            (PermissionCodename.CANDIDATE_VIEW, "View Candidates"),
            ("job.read", "View Jobs"),
            ("interview.create", "Create Interview Records"),
            ("interview.read", "View Interview Records"),
            ("interview.update", "Update Interview Records"),
            ("interview.delete", "Delete Interview Records"),
        ):
            Permission.objects.get_or_create(code=code, defaults={"name": name})
        self.role.permissions.add(
            *Permission.objects.filter(
                code__in=[
                    PermissionCodename.CANDIDATE_VIEW,
                    "job.read",
                    "interview.create",
                    "interview.read",
                    "interview.update",
                    "interview.delete",
                ]
            )
        )
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        CompanyMember.objects.create(company=self.company, user=self.other_user, role=self.role, is_active=True)
        self.company_header = {"HTTP_X_COMPANY_ID": str(self.company.pk)}
        self.client.credentials(HTTP_X_COMPANY_ID=str(self.company.pk))

        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Hiring",
            last_name="Manager",
            email="hiring@example.com",
            company_name="Acme",
        )
        self.other_lead = Lead.objects.create(
            owner=self.outsider,
            first_name="Other",
            last_name="Manager",
            email="other-hiring@example.com",
            company_name="Other Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=1001,
            client_job_designation="Python Developer",
            industry_designation="Software Engineer",
        )
        self.other_job = JobDescription.objects.create(
            lead=self.other_lead,
            client_job_id=1002,
            client_job_designation="Python Developer",
        )
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Jane Candidate",
            primary_email="jane.candidate@example.com",
            phone="+919876543210",
            current_title="Python Developer",
            current_designation="Software Engineer",
            current_location="Bengaluru",
            years_of_experience=Decimal("4.50"),
            expected_ctc=Decimal("1800000.00"),
            current_ctc=Decimal("1200000.00"),
            notice_period="30 days",
            expected_joining=date(2026, 6, 1),
        )

    def _answers(self):
        return [
            {
                "question": "Explain your recent Python project.",
                "answer": "Built DRF APIs.",
                "rating": 4,
            },
            {
                "question": "AWS experience?",
                "answer": "Worked on EC2 and S3.",
                "rating": 5,
            },
        ]

    def test_create_accepts_custom_interview_round(self):
        response = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "candidate_answer": self._answers(),
                "interview_round": "  Culture Fit ",
                "interview_status": "scheduled",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["data"]["interview_round"], "Culture Fit")
        self.assertEqual(InterviewQnA.objects.get(pk=response.data["data"]["id"]).interview_round, "Culture Fit")

    def test_create_accepts_half_point_rating(self):
        response = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "candidate_answer": [{"question": "Communication?", "answer": "Clear", "rating": 3.5}],
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        stored = InterviewQnA.objects.get(pk=response.data["data"]["id"]).candidate_answer
        self.assertEqual(stored[0]["rating"], 3.5)

    def test_create_rejects_rating_that_is_not_a_half_point(self):
        for bad in (3.3, True, "4"):
            response = self.client.post(
                "/interviews/qna/",
                {
                    "candidate": self.candidate.pk,
                    "job": self.job.pk,
                    "candidate_answer": [{"question": "Q", "answer": "A", "rating": bad}],
                },
                format="json",
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, bad)

    def test_create_rejects_interview_round_over_50_chars(self):
        response = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "candidate_answer": self._answers(),
                "interview_round": "x" * 51,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_create_update_and_list_interview_qna(self):
        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "candidate_answer": self._answers(),
                "interview_round": "HR",
                "interview_status": "scheduled",
            },
            format="json",
        )

        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.assertTrue(create.data["success"])
        data = create.data["data"]
        self.assertEqual(data["lead"], self.lead.pk)
        self.assertEqual(data["candidate"], self.candidate.pk)
        self.assertEqual(data["job"], self.job.pk)

        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.NEW)

        qna = InterviewQnA.objects.get(pk=data["id"])
        self.assertEqual(qna.lead_id, self.lead.pk)
        self.assertEqual(qna.candidate_answer[0]["question"], "Explain your recent Python project.")

        update = self.client.patch(
            f"/interviews/qna/{qna.pk}/",
            {
                "interview_status": "completed",
                "candidate_answer": [
                    {
                        "question": "Notice period?",
                        "answer": "30 days.",
                        "rating": 4,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(update.status_code, status.HTTP_200_OK)
        self.assertEqual(update.data["data"]["interview_status"], "completed")
        self.assertEqual(update.data["data"]["candidate_answer"][0]["answer"], "30 days.")

        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.INTERVIEW_L1)

        listing = self.client.get(f"/interviews/qna/?job={self.job.pk}")
        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        self.assertTrue(listing.data["success"])
        self.assertEqual(listing.data["data"]["count"], 1)
        self.assertEqual(listing.data["data"]["results"][0]["id"], qna.pk)

    def test_screening_overview_returns_best_match_candidates_and_qna(self):
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )
        qna = InterviewQnA.objects.create(
            candidate=self.candidate,
            job=self.job,
            lead=self.lead,
            candidate_answer=self._answers(),
            interview_round="HR",
            interview_status="completed",
        )

        response = self.client.get(f"/interviews/jobs/{self.job.pk}/screening-overview/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        rows = response.data["data"]["rows"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["candidate_id"], self.candidate.pk)
        self.assertEqual(rows[0]["candidate_phone"], "+919876543210")
        self.candidate.refresh_from_db()
        self.assertEqual(rows[0]["candidate_updated_at"], self.candidate.updated_at.isoformat())
        self.assertEqual(rows[0]["candidate_status"], self.candidate.status)
        self.assertEqual(str(rows[0]["expected_salary"]), "1800000.00")
        self.assertEqual(rows[0]["expected_joining_date"], "2026-06-01")
        self.assertEqual(str(rows[0]["current_ctc"]), "1200000.00")
        self.assertEqual(rows[0]["notice_period"], "30 days")
        self.assertEqual(rows[0]["current_designation"], "Software Engineer")
        self.assertEqual(rows[0]["current_location"], "Bengaluru")
        self.assertEqual(rows[0]["candidate_answer"][0]["question"], "Explain your recent Python project.")
        self.assertEqual(rows[0]["interview_detail"]["id"], qna.pk)
        self.assertEqual(rows[0]["questions"][0]["question"], "Explain your recent Python project.")
        self.assertEqual(rows[0]["questions"][1]["rating"], 5)
        self.assertEqual([item["id"] for item in rows[0]["interviews"]], [qna.pk])

    def test_screening_overview_returns_every_saved_round(self):
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )
        recruiter = InterviewQnA.objects.create(
            candidate=self.candidate,
            job=self.job,
            lead=self.lead,
            candidate_answer=[{"question": "Telugu fluency", "answer": "Good", "rating": 7}],
            interview_round="Recruiter",
        )
        l1 = InterviewQnA.objects.create(
            candidate=self.candidate,
            job=self.job,
            lead=self.lead,
            candidate_answer=[{"question": "System design", "answer": "Solid", "rating": 8.5}],
            interview_round="L1",
        )
        # Explicit dates: back-to-back saves can share a timestamp on coarse system clocks.
        InterviewQnA.objects.filter(pk=recruiter.pk).update(updated_at=timezone.now() - timedelta(days=2))
        InterviewQnA.objects.filter(pk=l1.pk).update(updated_at=timezone.now() - timedelta(days=1))
        l1.refresh_from_db()

        response = self.client.get(f"/interviews/jobs/{self.job.pk}/screening-overview/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        row = response.data["data"]["rows"][0]
        rounds = {item["interview_round"]: item for item in row["interviews"]}
        self.assertEqual(set(rounds), {"Recruiter", "L1"})
        self.assertEqual(rounds["Recruiter"]["id"], recruiter.pk)
        self.assertEqual(rounds["Recruiter"]["candidate_answer"][0]["answer"], "Good")
        self.assertEqual(rounds["L1"]["candidate_answer"][0]["rating"], 8.5)
        self.assertEqual(rounds["L1"]["updated_at"], l1.updated_at.isoformat())
        # The single-round fields still describe the newest round.
        self.assertEqual(row["interview_detail"]["id"], l1.pk)

    def test_stage_choices_come_from_candidate_job_stage_choices(self):
        response = self.client.get("/interviews/stage-choices/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        choices = response.data["data"]["choices"]
        values = {item["value"] for item in choices}
        self.assertIn("matched", values)
        self.assertIn("shortlisted", values)
        self.assertIn("on_hold", values)

    def test_interview_qna_selected_syncs_candidate_to_shortlisted(self):
        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "interview_round": "HR",
                "interview_status": "selected",
                "candidate_answer": [
                    {"question": "Ok to proceed?", "answer": "Yes", "rating": 5},
                ],
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.SHORTLISTED)

    def test_interview_qna_create_bumps_job_updated_at(self):
        stale = timezone.now() - timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(updated_at=stale)
        self.job.refresh_from_db()

        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "interview_round": "HR",
                "interview_status": "scheduled",
                "candidate_answer": [
                    {"question": "Intro?", "answer": "Hi", "rating": 4},
                ],
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.job.refresh_from_db()
        self.assertGreater(self.job.updated_at, stale)

    def test_interview_qna_offer_stage_syncs_candidate_status(self):
        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "interview_round": "Final",
                "interview_status": "completed",
                "candidate_answer": [
                    {
                        "question": "Offer details?",
                        "answer": "Accepted verbally",
                        "rating": 5,
                        "stage": "offer",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.OFFER)

    def test_interview_qna_hired_stage_syncs_candidate_status(self):
        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "interview_round": "Final",
                "interview_status": "completed",
                "candidate_answer": [
                    {
                        "question": "Start date?",
                        "answer": "Next month",
                        "rating": 5,
                        "stage": "hired",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.HIRED)

    def test_interview_qna_rejected_overrides_positive_stages(self):
        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "interview_round": "HR",
                "interview_status": "rejected",
                "candidate_answer": [
                    {
                        "question": "Skills?",
                        "answer": "Not a fit",
                        "stage": "offer",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.REJECTED)

    def test_qna_patch_syncs_candidate_status_reflected_in_best_match_list(self):
        """Regression: pipeline changes from QnA must show on GET /candidates/?best_match_job=…."""
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )
        qna = InterviewQnA.objects.create(
            candidate=self.candidate,
            job=self.job,
            lead=self.lead,
            interview_round="HR",
            interview_status="scheduled",
            candidate_answer=[{"question": "Ok?", "answer": "Yes"}],
        )
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.NEW)

        update = self.client.patch(
            f"/interviews/qna/{qna.pk}/",
            {"interview_status": "selected"},
            format="json",
        )
        self.assertEqual(update.status_code, status.HTTP_200_OK)
        self.assertEqual(update.data["data"]["candidate_status"], CandidateStatus.SHORTLISTED)

        listing = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job.pk)},
            format="json",
            **self.company_header,
        )
        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        results = listing.data["data"]["results"]
        row = next(r for r in results if r["id"] == self.candidate.pk)
        self.assertEqual(row["status"], CandidateStatus.SHORTLISTED)
        self.assertEqual(str(row["expected_salary"]), "1800000.00")
        self.assertEqual(row["expected_joining_date"], "2026-06-01")
        self.assertEqual(str(row["current_ctc"]), "1200000.00")
        self.assertEqual(row["notice_period"], "30 days")
        self.assertEqual(row["current_designation"], "Software Engineer")
        self.assertEqual(row["current_location"], "Bengaluru")

    def test_user_cannot_access_other_users_job_or_qna(self):
        hidden_qna = InterviewQnA.objects.create(
            candidate=self.candidate,
            job=self.other_job,
            lead=self.other_lead,
            interview_round="HR",
            interview_status="scheduled",
        )

        detail = self.client.get(f"/interviews/qna/{hidden_qna.pk}/")
        self.assertEqual(detail.status_code, status.HTTP_404_NOT_FOUND)

        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.other_job.pk,
                "interview_round": "L1",
                "interview_status": "scheduled",
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_404_NOT_FOUND)

    def test_save_and_list_default_questions_per_round(self):
        url = f"/interviews/jobs/{self.job.pk}/default-questions/"

        empty = self.client.get(url)
        self.assertEqual(empty.status_code, status.HTTP_200_OK)
        self.assertEqual(empty.data["data"]["results"], [])

        saved = self.client.put(
            url,
            {"interview_round": " Recruiter ", "questions": [" Telugu fluency ", "", "Expected salary"]},
            format="json",
        )
        self.assertEqual(saved.status_code, status.HTTP_200_OK)
        self.assertEqual(saved.data["data"]["interview_round"], "Recruiter")
        self.assertEqual(saved.data["data"]["questions"], ["Telugu fluency", "Expected salary"])

        # Saving again replaces the round's list instead of adding a second row.
        self.client.put(url, {"interview_round": "Recruiter", "questions": ["Notice period"]}, format="json")
        self.client.put(url, {"interview_round": "L1", "questions": ["System design"]}, format="json")
        self.assertEqual(ScreeningDefaultQuestions.objects.filter(job=self.job).count(), 2)

        listed = self.client.get(url)
        self.assertEqual(
            [(row["interview_round"], row["questions"]) for row in listed.data["data"]["results"]],
            [("L1", ["System design"]), ("Recruiter", ["Notice period"])],
        )
        self.assertEqual(
            ScreeningDefaultQuestions.objects.get(job=self.job, interview_round="Recruiter").updated_by,
            self.user,
        )

    def test_default_questions_require_access_to_the_job(self):
        url = f"/interviews/jobs/{self.other_job.pk}/default-questions/"
        self.assertEqual(self.client.get(url).status_code, status.HTTP_404_NOT_FOUND)
        response = self.client.put(url, {"interview_round": "Recruiter", "questions": ["Q"]}, format="json")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(ScreeningDefaultQuestions.objects.exists())

    def test_default_questions_validate_round(self):
        url = f"/interviews/jobs/{self.job.pk}/default-questions/"
        for payload in ({"questions": ["Q"]}, {"interview_round": "x" * 51, "questions": ["Q"]}):
            response = self.client.put(url, payload, format="json")
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, payload)

    def test_interviewer_name_is_saved_and_returned_in_overview(self):
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )
        create = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.candidate.pk,
                "job": self.job.pk,
                "interview_round": "Recruiter",
                "interviewer_name": "  Priya Nair ",
                "candidate_answer": [{"question": "Notice period?", "answer": "Immediate"}],
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.assertEqual(create.data["data"]["interviewer_name"], "Priya Nair")

        overview = self.client.get(f"/interviews/jobs/{self.job.pk}/screening-overview/")
        row = overview.data["data"]["rows"][0]
        self.assertEqual(row["interviews"][0]["interviewer_name"], "Priya Nair")

        too_long = self.client.patch(
            f"/interviews/qna/{create.data['data']['id']}/",
            {"interviewer_name": "x" * 151},
            format="json",
        )
        self.assertEqual(too_long.status_code, status.HTTP_400_BAD_REQUEST)
