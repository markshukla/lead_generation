from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.candidates.models import Candidate, CandidateJobCorelation
from apps.email_sync.services.bulk_email_merge_service import (
    apply_merge_tags,
    build_merge_context,
    find_unknown_merge_tags,
    resolve_job_for_bulk_email,
)
from apps.email_sync.services.bulk_email_template_service import DEFAULT_TEMPLATES
from apps.event_calendar.choices import EventEntityType
from apps.event_calendar.models import CalendarEvent
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


class BulkEmailMergeServiceTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="merge-test@example.com", password="x")
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Client",
            last_name="Lead",
            email="client@acme.com",
            company_name="ABC Technologies",
            company_domain="acme.com",
        )
        self.job = JobDescription.objects.create(
            client=self.lead,
            client_job_designation="Senior Data Engineer",
            job_location="Bengaluru",
            salary_min=1_200_000,
            salary_max=1_800_000,
            salary_currency="INR",
        )
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Rahul Sharma",
            primary_email="rahul@example.com",
            current_company="Fallback Co",
            expected_joining=date(2026, 9, 1),
            expected_ctc=Decimal("500000"),
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            client=self.lead,
            is_active=True,
        )

    def test_build_merge_context_maps_offer_fields(self):
        context = build_merge_context(candidate=self.candidate, job=self.job, coordinator=self.user)

        self.assertEqual(context["joining_date"], "Sep 01, 2026")
        self.assertEqual(context["offer_amount"], "500000")
        self.assertEqual(context["company_name"], "ABC Technologies")
        self.assertEqual(context["company_website"], "https://acme.com")
        self.assertIn("1,200,000", context["salary"])

    def test_apply_merge_tags_replaces_supported_tags_and_clears_missing_values(self):
        context = build_merge_context(candidate=self.candidate, job=self.job, coordinator=self.user)
        context["joining_date"] = ""
        template = (
            "Dear {{candidate_name}}, joining {{joining_date}} amount {{offer_amount}} "
            "at {{company_name}} malformed {{joining_d}} {{}} {{5}}"
        )
        merged = apply_merge_tags(template, context)

        self.assertIn("Dear Rahul Sharma", merged)
        self.assertIn("amount 500000", merged)
        self.assertIn("at ABC Technologies", merged)
        self.assertNotIn("{{candidate_name}}", merged)
        self.assertNotIn("{{offer_amount}}", merged)
        self.assertNotIn("{{joining_date}}", merged)
        self.assertIn("{{joining_d}}", merged)
        self.assertIn("{{}}", merged)

    def test_apply_merge_tags_preserves_zero_offer_amount(self):
        context = build_merge_context(candidate=self.candidate, job=self.job, coordinator=self.user)
        context["offer_amount"] = "0"
        merged = apply_merge_tags("Amount: {{offer_amount}}", context)
        self.assertEqual(merged, "Amount: 0")

    def test_resolve_job_for_bulk_email_uses_candidate_link_when_job_id_missing(self):
        resolved = resolve_job_for_bulk_email(user=self.user, candidate=self.candidate, job_id=None)
        self.assertEqual(resolved.pk, self.job.pk)

    def test_interview_fields_from_calendar_event(self):
        start_at = timezone.now().replace(hour=15, minute=30, second=0, microsecond=0)
        CalendarEvent.objects.create(
            created_by=self.user,
            entity_type=EventEntityType.CANDIDATE,
            candidate=self.candidate,
            subject="Interview",
            description="Round 1",
            start_at=start_at,
            end_at=start_at + timezone.timedelta(hours=1),
            additional_info={"meeting_link": "https://teams.microsoft.com/meet/abc"},
        )

        context = build_merge_context(candidate=self.candidate, job=self.job, coordinator=self.user)
        self.assertTrue(context["interview_date"])
        self.assertTrue(context["interview_time"])
        self.assertEqual(context["meeting_link"], "https://teams.microsoft.com/meet/abc")

    def test_offer_template_renders_without_supported_placeholders(self):
        offer_template = next(template for template in DEFAULT_TEMPLATES if template.id == "offer")
        context = build_merge_context(candidate=self.candidate, job=self.job, coordinator=self.user)
        merged_subject = apply_merge_tags(offer_template.subject, context)
        merged_body = apply_merge_tags(offer_template.body_html, context, escape_values=True)

        self.assertNotIn("{{candidate_name}}", merged_body)
        self.assertNotIn("{{joining_date}}", merged_body)
        self.assertNotIn("{{offer_amount}}", merged_body)
        self.assertNotIn("{{company_name}}", merged_subject)
        self.assertIn("Rahul Sharma", merged_body)
        self.assertIn("500000", merged_body)

    def test_rejected_template_renders_without_supported_placeholders(self):
        rejected_template = next(template for template in DEFAULT_TEMPLATES if template.id == "rejected")
        context = build_merge_context(candidate=self.candidate, job=self.job, coordinator=self.user)
        merged_subject = apply_merge_tags(rejected_template.subject, context)
        merged_body = apply_merge_tags(rejected_template.body_html, context, escape_values=True)

        self.assertNotIn("{{candidate_name}}", merged_body)
        self.assertNotIn("{{job_title}}", merged_body)
        self.assertNotIn("{{company_name}}", merged_subject)
        self.assertIn("Rahul Sharma", merged_body)
        self.assertIn("Senior Data Engineer", merged_body)
        self.assertIn("ABC Technologies", merged_body)

    def test_find_unknown_merge_tags_ignores_supported_and_flags_invalid(self):
        unknown = find_unknown_merge_tags("Hi {{candidate_name}} {{joining_d}} {{not_a_tag}}")
        self.assertEqual(unknown, {"joining_d", "not_a_tag"})
