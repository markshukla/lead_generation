from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates.choices import CandidateJobLinkSource, CandidateJobStage
from apps.companies.models import Company, CompanyMember, Role
from apps.interviews.models import InterviewQnA
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


User = get_user_model()


class ScreeningCompanyScopeTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="screening-owner@example.com", password="x")
        self.teammate = User.objects.create_user(email="screening-teammate@example.com", password="x")
        self.outsider = User.objects.create_user(email="screening-outsider@example.com", password="x")
        self.client.force_authenticate(user=self.user)

        self.company = Company.objects.create(name="Screening Co", created_by=self.user)
        self.role = Role.objects.create(name="Recruiter", company=self.company, is_editable=False)
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        CompanyMember.objects.create(company=self.company, user=self.teammate, role=self.role, is_active=True)
        self.company_header = {"HTTP_X_COMPANY_ID": str(self.company.pk)}

        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Hiring",
            last_name="Manager",
            email="hiring.manager@example.com",
            company_name="Screening Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            owner=self.user,
            client_job_designation="Backend Engineer",
            industry_designation="Backend Engineer",
        )
        self.hidden_lead = Lead.objects.create(
            owner=self.outsider,
            first_name="Hidden",
            last_name="Manager",
            email="hidden.manager@example.com",
            company_name="Hidden Co",
        )
        self.hidden_job = JobDescription.objects.create(
            lead=self.hidden_lead,
            owner=self.outsider,
            client_job_designation="Hidden Engineer",
            industry_designation="Hidden Engineer",
        )

        self.team_candidate = Candidate.objects.create(
            user=self.teammate,
            full_name="Visible Team Candidate",
            primary_email="visible.team.candidate@example.com",
            current_title="Backend Engineer",
            industry_designation="Backend Engineer",
        )
        self.hidden_candidate = Candidate.objects.create(
            user=self.outsider,
            full_name="Hidden Candidate",
            primary_email="hidden.candidate@example.com",
            current_title="Backend Engineer",
            industry_designation="Backend Engineer",
        )

    @staticmethod
    def _answers():
        return [{"question": "Python?", "answer": "Yes", "rating": 4}]

    def test_screening_overview_respects_company_scope(self):
        CandidateJobCorelation.objects.create(
            candidate=self.team_candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )
        qna = InterviewQnA.objects.create(
            candidate=self.team_candidate,
            job=self.job,
            lead=self.lead,
            interview_round="HR",
            interview_status="completed",
            candidate_answer=self._answers(),
        )

        response = self.client.get(
            f"/interviews/jobs/{self.job.pk}/screening-overview/",
            **self.company_header,
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data["data"]["rows"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["candidate_id"], self.team_candidate.pk)
        self.assertEqual(rows[0]["interview_detail"]["id"], qna.pk)

    def test_screening_create_with_company_scope_allows_team_candidate(self):
        response = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.team_candidate.pk,
                "job": self.job.pk,
                "interview_round": "HR",
                "interview_status": "scheduled",
                "candidate_answer": self._answers(),
            },
            format="json",
            **self.company_header,
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        payload = response.data["data"]
        self.assertEqual(payload["candidate"], self.team_candidate.pk)
        self.assertEqual(payload["job"], self.job.pk)
        self.assertEqual(payload["lead"], self.lead.pk)
        self.assertTrue(
            InterviewQnA.objects.filter(
                candidate=self.team_candidate,
                job=self.job,
                lead=self.lead,
                is_active=True,
            ).exists()
        )

    def test_screening_update_with_company_scope_preserves_relationships(self):
        qna = InterviewQnA.objects.create(
            candidate=self.team_candidate,
            job=self.job,
            lead=self.lead,
            interview_round="HR",
            interview_status="scheduled",
            candidate_answer=self._answers(),
        )

        response = self.client.patch(
            f"/interviews/qna/{qna.pk}/",
            {
                "interview_status": "completed",
                "candidate_answer": [{"question": "Python?", "answer": "Advanced", "rating": 5}],
            },
            format="json",
            **self.company_header,
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        qna.refresh_from_db()
        self.assertEqual(qna.candidate_id, self.team_candidate.pk)
        self.assertEqual(qna.job_id, self.job.pk)
        self.assertEqual(qna.lead_id, self.lead.pk)
        self.assertEqual(qna.interview_status, "completed")

    def test_screening_create_rejects_inaccessible_candidate(self):
        response = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.hidden_candidate.pk,
                "job": self.job.pk,
                "interview_round": "HR",
                "interview_status": "scheduled",
                "candidate_answer": self._answers(),
            },
            format="json",
            **self.company_header,
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.data["error"]["fields"]["candidate"],
            "Candidate is not accessible.",
        )

    def test_screening_create_rejects_inaccessible_job(self):
        response = self.client.post(
            "/interviews/qna/",
            {
                "candidate": self.team_candidate.pk,
                "job": self.hidden_job.pk,
                "interview_round": "HR",
                "interview_status": "scheduled",
                "candidate_answer": self._answers(),
            },
            format="json",
            **self.company_header,
        )

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_screening_create_without_company_scope_preserves_existing_behavior(self):
        own_candidate = Candidate.objects.create(
            user=self.user,
            full_name="Owner Candidate",
            primary_email="owner.candidate@example.com",
            current_title="Backend Engineer",
            industry_designation="Backend Engineer",
        )

        response = self.client.post(
            "/interviews/qna/",
            {
                "candidate": own_candidate.pk,
                "job": self.job.pk,
                "interview_round": "HR",
                "interview_status": "scheduled",
                "candidate_answer": self._answers(),
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["data"]["candidate"], own_candidate.pk)
