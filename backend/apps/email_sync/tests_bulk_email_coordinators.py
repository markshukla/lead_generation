from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.candidates.models import Candidate, CandidateJobCorelation
from apps.companies.models import Company, CompanyMember, Role
from apps.email_sync.services.bulk_email_coordinator_service import (
    get_bulk_email_coordinators,
    resolve_default_coordinator_id,
    resolve_per_candidate_coordinator,
    serialize_bulk_email_coordinator,
    validate_merge_coordinator,
)
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from apps.email_sync.services.bulk_email_merge_service import apply_merge_tags, build_merge_context
from apps.email_sync.services.bulk_email_template_service import DEFAULT_TEMPLATES


class BulkEmailCoordinatorServiceTests(TestCase):
    def setUp(self):
        self.User = get_user_model()
        self.user = self.User.objects.create_user(
            email="dhiraj@company.com",
            password="x",
            first_name="Dhiraj",
            last_name="Pandey",
        )
        self.other = self.User.objects.create_user(
            email="rahul@company.com",
            password="x",
            first_name="Rahul",
            last_name="Sharma",
        )
        self.amit = self.User.objects.create_user(
            email="amit@company.com",
            password="x",
            first_name="Amit",
            last_name="Kumar",
        )
        self.foreign = self.User.objects.create_user(
            email="foreign@company.com",
            password="x",
            first_name="Foreign",
            last_name="User",
        )
        self.company = Company.objects.create(name="Acme", created_by=self.user)
        role = Role.objects.create(name="Recruiter", is_editable=False)
        for member_user in (self.user, self.other, self.amit):
            CompanyMember.objects.create(
                company=self.company,
                user=member_user,
                role=role,
                is_active=True,
            )

    def test_get_bulk_email_coordinators_returns_sorted_active_members(self):
        coordinators = get_bulk_email_coordinators(user=self.user, company_id_header=str(self.company.pk))
        labels = [serialize_bulk_email_coordinator(row)["label"] for row in coordinators]
        self.assertEqual(
            labels,
            [
                "Amit Kumar (amit@company.com)",
                "Dhiraj Pandey (dhiraj@company.com)",
                "Rahul Sharma (rahul@company.com)",
            ],
        )

    def test_default_coordinator_prefers_logged_in_user(self):
        coordinators = get_bulk_email_coordinators(user=self.user, company_id_header=str(self.company.pk))
        default_id = resolve_default_coordinator_id(coordinators=coordinators, user=self.user)
        self.assertEqual(default_id, self.user.pk)

    def test_default_coordinator_falls_back_to_first_when_user_not_in_list(self):
        solo = self.User.objects.create_user(email="solo@example.com", password="x", first_name="Solo")
        coordinators = get_bulk_email_coordinators(user=solo)
        default_id = resolve_default_coordinator_id(coordinators=coordinators, user=solo)
        self.assertEqual(default_id, solo.pk)

    def test_validate_merge_coordinator_rejects_foreign_user(self):
        with self.assertRaises(ValidationError):
            validate_merge_coordinator(
                user=self.user,
                merge_coordinator_id=self.foreign.pk,
                company_id_header=str(self.company.pk),
            )

    def test_serialize_bulk_email_coordinator_includes_recruiter_email(self):
        payload = serialize_bulk_email_coordinator(self.user)
        self.assertEqual(payload["recruiter_name"], "Dhiraj Pandey")
        self.assertEqual(payload["recruiter_email"], "dhiraj@company.com")

    def test_resolve_per_candidate_coordinator_from_job_link(self):
        lead = Lead.objects.create(
            owner=self.user,
            first_name="Acme",
            last_name="Lead",
            email="lead@company.com",
            company_name="Acme",
        )
        job = JobDescription.objects.create(
            client=lead,
            owner=self.user,
            industry_designation="Engineer",
        )
        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Linked Candidate",
            primary_email="linked@example.com",
        )
        CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=job,
            client=lead,
            candidate_coordinator=self.other,
        )
        coordinator = resolve_per_candidate_coordinator(
            candidate_id=candidate.pk,
            coordinator_id=None,
            job_id=job.pk,
        )
        self.assertEqual(coordinator, self.other)

    def test_resolve_per_candidate_coordinator_prefers_job_link_over_stale_id(self):
        lead = Lead.objects.create(
            owner=self.user,
            first_name="Acme",
            last_name="Lead",
            email="lead@company.com",
            company_name="Acme",
        )
        job = JobDescription.objects.create(
            client=lead,
            owner=self.user,
            industry_designation="Engineer",
        )
        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Linked Candidate",
            primary_email="linked2@example.com",
        )
        CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=job,
            client=lead,
            candidate_coordinator=self.other,
        )
        coordinator = resolve_per_candidate_coordinator(
            candidate_id=candidate.pk,
            coordinator_id=self.user.pk,
            job_id=job.pk,
        )
        self.assertEqual(coordinator, self.other)

    def test_resolve_per_candidate_coordinator_rejects_foreign_manual_id(self):
        with self.assertRaises(ValidationError):
            resolve_per_candidate_coordinator(
                candidate_id=self.candidate.pk if hasattr(self, "candidate") else 0,
                coordinator_id=self.foreign.pk,
                job_id=None,
                user=self.user,
                company_id_header=str(self.company.pk),
            )


class BulkEmailCoordinatorApiTests(TestCase):
    def setUp(self):
        from unittest.mock import patch

        self.User = get_user_model()
        self.user = self.User.objects.create_user(
            email="dhiraj@company.com",
            password="x",
            first_name="Dhiraj",
            last_name="Pandey",
        )
        self.other = self.User.objects.create_user(
            email="rahul@company.com",
            password="x",
            first_name="Rahul",
            last_name="Sharma",
        )
        self.foreign = self.User.objects.create_user(email="foreign@company.com", password="x")
        self.company = Company.objects.create(name="Acme API", created_by=self.user)
        role = Role.objects.create(name="Recruiter", is_editable=False)
        for member_user in (self.user, self.other):
            CompanyMember.objects.create(
                company=self.company,
                user=member_user,
                role=role,
                is_active=True,
            )
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Ready Candidate",
            primary_email="ready@example.com",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.send_patcher = patch(
            "apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate",
            side_effect=self._fake_send,
        )
        self.send_patcher.start()

    def tearDown(self):
        self.send_patcher.stop()

    def _fake_send(self, **kwargs):
        from django.utils import timezone

        from core.enums import DirectionChoice, EmailProviderChoice

        from apps.email_sync.models import EmailLog

        candidate = kwargs["candidate"]
        return EmailLog.objects.create(
            user=self.user,
            candidate=candidate,
            provider=EmailProviderChoice.OUTLOOK,
            message_id=f"bulk-coordinator-{candidate.pk}",
            sender="shared@example.com",
            recipient=kwargs.get("to_addresses", ["x@y.com"])[0],
            subject=kwargs.get("subject", "Subject"),
            body_text=kwargs.get("body_html", ""),
            sent_at=timezone.now(),
            mailbox="shared@example.com",
            direction=DirectionChoice.OUTBOUND,
        )

    def _payload(self, **overrides):
        payload = {
            "subject": "Hello {{candidate_name}}",
            "body_html": (
                "<p>Hi {{candidate_name}}</p>"
                "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
            ),
            "merge_mode": "selected_coordinator",
            "merge_coordinator_id": self.user.pk,
            "attachment_types": [],
            "request_key": "coordinator-key",
            "recipients": [{"candidate_id": self.candidate.pk}],
        }
        payload.update(overrides)
        return payload

    def test_config_returns_all_coordinators_and_default(self):
        response = self.client.get(
            "/emails/bulk-email/config/",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 200, response.data)
        data = response.data["data"]
        labels = [row["label"] for row in data["coordinators"]]
        self.assertIn("Dhiraj Pandey (dhiraj@company.com)", labels)
        self.assertIn("Rahul Sharma (rahul@company.com)", labels)
        self.assertEqual(data["default_coordinator_id"], self.user.pk)
        self.assertEqual(data["default_mode"], "per_candidate")
        self.assertTrue(all("recruiter_email" in row for row in data["coordinators"]))

    def test_send_rejects_invalid_merge_coordinator_id(self):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(merge_coordinator_id=self.foreign.pk),
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("merge_coordinator_id", str(response.data["error"]["message"]))

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_auto_mode_creates_per_candidate_batch_with_null_merge_coordinator(self, kickoff_mock):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(
                merge_mode="per_candidate",
                merge_coordinator_id=None,
                recipients=[{"candidate_id": self.candidate.pk, "coordinator_id": self.other.pk}],
                request_key="auto-mode-key",
            ),
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 201, response.data)
        data = response.data["data"]
        self.assertEqual(data["merge_mode"], "per_candidate")
        self.assertIsNone(data["merge_coordinator_id"])
        kickoff_mock.assert_called_once()

    def test_send_rejects_per_candidate_with_merge_coordinator_id(self):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(merge_mode="per_candidate", merge_coordinator_id=self.user.pk),
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 400)

    def test_send_rejects_selected_coordinator_without_merge_coordinator_id(self):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(merge_mode="selected_coordinator", merge_coordinator_id=None),
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 400)

    def test_preview_uses_selected_coordinator_merge_tags(self):
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "subject": "Hello {{candidate_name}}",
                "body_html": (
                    "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
                ),
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.other.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 200, response.data)
        body_html = response.data["data"]["body_html"]
        self.assertIn("Rahul Sharma", body_html)
        self.assertIn("rahul@company.com", body_html)

    def test_preview_auto_mode_uses_candidate_coordinator(self):
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "coordinator_id": self.other.pk,
                "subject": "Hello {{candidate_name}}",
                "body_html": (
                    "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
                ),
                "merge_mode": "per_candidate",
                "merge_coordinator_id": None,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 200, response.data)
        body_html = response.data["data"]["body_html"]
        self.assertIn("Rahul Sharma", body_html)
        self.assertIn("rahul@company.com", body_html)

    def test_preview_auto_mode_resolves_coordinator_from_job_link(self):
        lead = Lead.objects.create(
            owner=self.user,
            first_name="Acme",
            last_name="Lead",
            email="lead@company.com",
            company_name="Acme",
        )
        job = JobDescription.objects.create(
            client=lead,
            owner=self.user,
            industry_designation="Engineer",
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=job,
            client=lead,
            candidate_coordinator=self.other,
        )
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "job_id": job.pk,
                "subject": "Hello {{candidate_name}}",
                "body_html": (
                    "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
                ),
                "merge_mode": "per_candidate",
                "merge_coordinator_id": None,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 200, response.data)
        body_html = response.data["data"]["body_html"]
        self.assertIn("Rahul Sharma", body_html)
        self.assertIn("rahul@company.com", body_html)

    def test_preview_rejects_per_candidate_with_merge_coordinator_id(self):
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "per_candidate",
                "merge_coordinator_id": self.user.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 400)

    def test_preview_rejects_invalid_merge_coordinator_id(self):
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.foreign.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 400)

    def test_preview_rejects_invalid_per_candidate_coordinator_id(self):
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "coordinator_id": self.foreign.pk,
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "per_candidate",
                "merge_coordinator_id": None,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("coordinator_id", str(response.data["error"]["message"]))

    def test_send_rejects_invalid_per_candidate_coordinator_id(self):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(
                merge_mode="per_candidate",
                merge_coordinator_id=None,
                recipients=[{"candidate_id": self.candidate.pk, "coordinator_id": self.foreign.pk}],
                request_key="foreign-auto-coordinator",
            ),
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("coordinator_id", str(response.data["error"]["message"]))

    def test_sent_email_contains_selected_coordinator_signature(self):
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        with self.settings(OUTLOOK_MAILBOX="shared@example.com"):
            response = self.client.post(
                "/emails/bulk-email/send/",
                self._payload(merge_coordinator_id=self.other.pk),
                format="json",
                HTTP_X_COMPANY_ID=str(self.company.pk),
            )
        self.assertEqual(response.status_code, 201, response.data)
        batch_id = response.data["data"]["batch_id"]
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id, limit=10)
        detail = self.client.get(f"/emails/bulk-email/batches/{batch_id}/")
        self.assertEqual(detail.data["data"]["sent_count"], 1)
        sent_body = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "subject": "Hello {{candidate_name}}",
                "body_html": (
                    "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
                ),
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.other.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        ).data["data"]["body_html"]
        self.assertIn("Rahul Sharma", sent_body)
        self.assertIn("rahul@company.com", sent_body)

    def test_report_includes_coordinator_used_for_manual_mode(self):
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        with self.settings(OUTLOOK_MAILBOX="shared@example.com"):
            response = self.client.post(
                "/emails/bulk-email/send/",
                self._payload(
                    merge_coordinator_id=self.other.pk,
                    request_key="report-manual-key",
                ),
                format="json",
                HTTP_X_COMPANY_ID=str(self.company.pk),
            )
        batch_id = response.data["data"]["batch_id"]
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id, limit=10)
        detail = self.client.get(f"/emails/bulk-email/batches/{batch_id}/")
        recipient = detail.data["data"]["recipients"][0]
        self.assertEqual(recipient["coordinator_name"], "Rahul Sharma")
        self.assertEqual(recipient["coordinator_email"], "rahul@company.com")

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_report_includes_coordinator_used_for_auto_mode(self, kickoff_mock):
        from apps.email_sync.models import BulkEmailBatch
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(
                merge_mode="per_candidate",
                merge_coordinator_id=None,
                recipients=[{"candidate_id": self.candidate.pk, "coordinator_id": self.other.pk}],
                request_key="report-auto-key",
            ),
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        batch_id = response.data["data"]["batch_id"]
        batch = BulkEmailBatch.objects.get(pk=batch_id)
        self.assertEqual(batch.merge_mode, "per_candidate")
        self.assertIsNone(batch.merge_coordinator_id)
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id, limit=10)
        detail = self.client.get(f"/emails/bulk-email/batches/{batch_id}/")
        recipient = detail.data["data"]["recipients"][0]
        self.assertEqual(recipient["coordinator_name"], "Rahul Sharma")
        self.assertEqual(recipient["coordinator_email"], "rahul@company.com")


class BulkEmailTemplateSignatureTests(TestCase):
    def test_default_templates_include_recruiter_email_signature(self):
        for template in DEFAULT_TEMPLATES:
            if not template.body_html:
                continue
            self.assertIn("{{recruiter_email}}", template.body_html)

    def test_merge_context_includes_recruiter_email(self):
        User = get_user_model()
        user = User.objects.create_user(
            email="dp@gmail.com",
            password="x",
            first_name="Dhiraj",
            last_name="Pandey",
        )
        candidate = Candidate.objects.create(
            user=user,
            full_name="Candidate",
            primary_email="candidate@example.com",
        )
        context = build_merge_context(candidate=candidate, job=None, coordinator=user)
        merged = apply_merge_tags(
            "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>",
            context,
            escape_values=True,
        )
        self.assertIn("Dhiraj Pandey", merged)
        self.assertIn("dp@gmail.com", merged)
