from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates import selectors as candidate_selectors
from apps.companies.models import Company, CompanyMember, Role
from apps.jobs.models.job_model import JobDescription
from apps.leads.models.lead_model import Lead


User = get_user_model()


class CandidateCompanyScopeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="scope-owner@example.com", password="password")
        self.teammate = User.objects.create_user(email="scope-teammate@example.com", password="password")
        self.outsider = User.objects.create_user(email="scope-outsider@example.com", password="password")

        self.company = Company.objects.create(name="Scope Company", created_by=self.user)
        self.role = Role.objects.create(name="Recruiter", company=self.company, is_editable=False)
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        CompanyMember.objects.create(company=self.company, user=self.teammate, role=self.role, is_active=True)

        self.team_lead = Lead.objects.create(
            owner=self.teammate,
            first_name="Team",
            last_name="Lead",
            email="team.lead@example.com",
            company_name="Scope Company",
        )
        self.foreign_lead = Lead.objects.create(
            owner=self.outsider,
            first_name="Foreign",
            last_name="Lead",
            email="foreign.lead@example.com",
            company_name="Other Company",
        )
        self.team_job = JobDescription.objects.create(lead=self.team_lead, industry_designation="Team Job")
        self.foreign_job = JobDescription.objects.create(lead=self.foreign_lead, industry_designation="Foreign Job")

    def test_company_scope_includes_member_owned_candidate(self):
        candidate = Candidate.objects.create(
            full_name="Owned Candidate",
            primary_email="owned@example.com",
            user=self.teammate,
        )
        qs = candidate_selectors.get_candidate_visibility_queryset(
            user=self.user,
            company_id=str(self.company.pk),
        )
        self.assertTrue(qs.filter(pk=candidate.pk).exists())

    def test_company_scope_includes_unassigned_candidate_when_linked_to_company_job(self):
        candidate = Candidate.objects.create(
            full_name="Linked Candidate",
            primary_email="linked@example.com",
            user=None,
        )
        CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=self.team_job,
            lead=self.team_lead,
        )
        qs = candidate_selectors.get_candidate_visibility_queryset(
            user=self.user,
            company_id=str(self.company.pk),
        )
        self.assertTrue(qs.filter(pk=candidate.pk).exists())

    def test_company_scope_excludes_unassigned_candidate_linked_to_foreign_job(self):
        candidate = Candidate.objects.create(
            full_name="Foreign Linked Candidate",
            primary_email="foreign-linked@example.com",
            user=None,
        )
        CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=self.foreign_job,
            lead=self.foreign_lead,
        )
        qs = candidate_selectors.get_candidate_visibility_queryset(
            user=self.user,
            company_id=str(self.company.pk),
        )
        self.assertFalse(qs.filter(pk=candidate.pk).exists())

    def test_staff_user_does_not_bypass_company_scope(self):
        staff_user = User.objects.create_user(
            email="scope-staff@example.com",
            password="password",
            is_staff=True,
        )
        CompanyMember.objects.create(company=self.company, user=staff_user, role=self.role, is_active=True)

        visible_candidate = Candidate.objects.create(
            full_name="Visible Staff Candidate",
            primary_email="visible-staff@example.com",
            user=self.teammate,
        )
        hidden_candidate = Candidate.objects.create(
            full_name="Hidden Staff Candidate",
            primary_email="hidden-staff@example.com",
            user=self.outsider,
        )

        qs = candidate_selectors.get_candidate_visibility_queryset(
            user=staff_user,
            company_id=str(self.company.pk),
        )
        self.assertTrue(qs.filter(pk=visible_candidate.pk).exists())
        self.assertFalse(qs.filter(pk=hidden_candidate.pk).exists())
