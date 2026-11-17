from django.contrib import admin
from django.contrib.auth import get_user_model
from django.test import RequestFactory, TestCase
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.models import Candidate
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from apps.notes.admin import NoteAdmin
from apps.notes.models import Note

User = get_user_model()


class NoteApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="notes-user@example.com",
            password="testpass123",
        )
        self.other_user = User.objects.create_user(
            email="notes-other@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Acme",
            last_name="HR",
            email="acme.notes@example.com",
            company_name="Acme Corp",
        )
        self.candidate = Candidate.objects.create(
            primary_email="candidate.notes@example.com",
            full_name="Candidate Notes",
            user=self.user,
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            owner=self.user,
            industry_designation="Backend Engineer",
        )
        self.list_url = "/notes/notes/"

    def _unwrap(self, response):
        data = response.json()
        return data.get("data", data)

    def test_create_lead_note(self):
        response = self.client.post(
            self.list_url,
            {"lead": self.lead.id, "note": "Lead follow-up"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        payload = self._unwrap(response)
        self.assertEqual(payload["lead"], self.lead.id)
        self.assertIsNone(payload["candidate"])
        self.assertIsNone(payload["job_description"])

    def test_create_lead_note_accepts_client_alias(self):
        response = self.client.post(
            self.list_url,
            {"client": self.lead.id, "note": "Lead alias follow-up"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        payload = self._unwrap(response)
        self.assertEqual(payload["lead"], self.lead.id)
        self.assertEqual(payload["client"], self.lead.id)
        self.assertIsNone(payload["candidate"])
        self.assertIsNone(payload["job_description"])

    def test_create_candidate_note(self):
        response = self.client.post(
            self.list_url,
            {"candidate": self.candidate.id, "note": "Candidate follow-up"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        payload = self._unwrap(response)
        self.assertEqual(payload["candidate"], self.candidate.id)
        self.assertIsNone(payload["lead"])
        self.assertIsNone(payload["job_description"])

    def test_create_job_note(self):
        response = self.client.post(
            self.list_url,
            {"job_description": self.job.id, "note": "Client prefers immediate joiners"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        payload = self._unwrap(response)
        self.assertEqual(payload["job_description"], self.job.id)
        self.assertIsNone(payload["lead"])
        self.assertIsNone(payload["candidate"])

    def test_list_job_notes_by_job_description_query_param(self):
        Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="First job note",
        )
        Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="Second job note",
        )
        Note.objects.create(
            user=self.user,
            candidate=self.candidate,
            note="Unrelated candidate note",
        )

        response = self.client.get(self.list_url, {"job_description": self.job.id})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        results = payload if isinstance(payload, list) else payload.get("results", payload)
        self.assertEqual(len(results), 2)
        self.assertTrue(all(item["job_description"] == self.job.id for item in results))

    def test_list_job_notes_by_job_description_id_alias(self):
        Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="Alias filter note",
        )
        response = self.client.get(self.list_url, {"job_description_id": self.job.id})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        results = payload if isinstance(payload, list) else payload.get("results", payload)
        self.assertEqual(len(results), 1)

    def test_update_job_note(self):
        note = Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="Original",
        )
        response = self.client.patch(
            f"{self.list_url}{note.id}/",
            {"note": "Updated job note"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        self.assertEqual(payload["id"], note.id)
        self.assertEqual(payload["job_description"], self.job.id)
        self.assertEqual(payload["lead"], None)
        self.assertEqual(payload["client"], None)
        self.assertEqual(payload["candidate"], None)
        self.assertEqual(payload["note"], "Updated job note")
        note.refresh_from_db()
        self.assertEqual(note.note, "Updated job note")

    def test_update_candidate_note_returns_full_payload(self):
        note = Note.objects.create(
            user=self.user,
            candidate=self.candidate,
            note="Candidate original",
        )
        response = self.client.patch(
            f"{self.list_url}{note.id}/",
            {"note": "Candidate updated"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        self.assertEqual(payload["id"], note.id)
        self.assertEqual(payload["candidate"], self.candidate.id)
        self.assertEqual(payload["lead"], None)
        self.assertEqual(payload["client"], None)
        self.assertEqual(payload["job_description"], None)
        self.assertEqual(payload["note"], "Candidate updated")
        note.refresh_from_db()
        self.assertEqual(note.note, "Candidate updated")

    def test_retrieve_lead_note_returns_compatible_fields(self):
        note = Note.objects.create(
            user=self.user,
            lead=self.lead,
            note="Lead detail",
        )
        response = self.client.get(f"{self.list_url}{note.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        self.assertEqual(payload["id"], note.id)
        self.assertEqual(payload["lead"], self.lead.id)
        self.assertEqual(payload["client"], self.lead.id)
        self.assertIsNone(payload["candidate"])
        self.assertIsNone(payload["job_description"])

    def test_reject_conflicting_lead_and_client_targets(self):
        other_lead = Lead.objects.create(
            owner=self.user,
            first_name="Other",
            last_name="Alias",
            email="other.alias@example.com",
            company_name="Alias Corp",
        )
        response = self.client.post(
            self.list_url,
            {"lead": self.lead.id, "client": other_lead.id, "note": "Conflict"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_delete_job_note(self):
        note = Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="Delete me",
        )
        response = self.client.delete(f"{self.list_url}{note.id}/")
        self.assertIn(response.status_code, (status.HTTP_204_NO_CONTENT, status.HTTP_200_OK))
        self.assertFalse(Note.objects.filter(pk=note.pk, is_active=True).exists())

    def test_reject_note_with_multiple_targets(self):
        response = self.client.post(
            self.list_url,
            {
                "lead": self.lead.id,
                "candidate": self.candidate.id,
                "note": "Invalid",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            self.list_url,
            {
                "candidate": self.candidate.id,
                "job_description": self.job.id,
                "note": "Invalid",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reject_note_with_no_target(self):
        response = self.client.post(
            self.list_url,
            {"note": "Invalid"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_user_only_sees_own_notes(self):
        Note.objects.create(
            user=self.other_user,
            job_description=self.job,
            note="Other user note",
        )
        Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="My note",
        )
        response = self.client.get(self.list_url, {"job_description": self.job.id})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        results = payload if isinstance(payload, list) else payload.get("results", payload)
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["note"], "My note")

    def test_list_job_notes_bulk_filter(self):
        other_job = JobDescription.objects.create(
            lead=self.lead,
            owner=self.user,
            industry_designation="Frontend Engineer",
        )
        Note.objects.create(user=self.user, job_description=self.job, note="Job one note")
        Note.objects.create(user=self.user, job_description=other_job, note="Job two note")

        response = self.client.get(self.list_url, {"job_description__in": f"{self.job.id},{other_job.id}"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        results = payload if isinstance(payload, list) else payload.get("results", payload)
        self.assertEqual(len(results), 2)

    def test_reject_note_on_other_users_lead(self):
        other_lead = Lead.objects.create(
            owner=self.other_user,
            first_name="Other",
            last_name="Lead",
            email="other.lead@example.com",
            company_name="Other Corp",
        )
        response = self.client.post(
            self.list_url,
            {"lead": other_lead.id, "note": "Should fail"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reject_note_on_inaccessible_candidate(self):
        other_candidate = Candidate.objects.create(
            primary_email="other.candidate@example.com",
            full_name="Other Candidate",
            user=self.other_user,
        )
        response = self.client.post(
            self.list_url,
            {"candidate": other_candidate.id, "note": "Should fail"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reject_note_on_inaccessible_job(self):
        other_lead = Lead.objects.create(
            owner=self.other_user,
            first_name="Other",
            last_name="Company",
            email="other.job@example.com",
            company_name="Other Corp",
        )
        other_job = JobDescription.objects.create(
            lead=other_lead,
            owner=self.other_user,
            industry_designation="Hidden Job",
        )
        response = self.client.post(
            self.list_url,
            {"job_description": other_job.id, "note": "Should fail"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class NoteAdminTests(TestCase):
    def test_note_admin_form_builds_with_actual_target_fields(self):
        user = User.objects.create_user(
            email="notes-admin@example.com",
            password="testpass123",
            is_staff=True,
            is_superuser=True,
        )
        request = RequestFactory().get("/admin/notes/note/add/")
        request.user = user

        note_admin = admin.site._registry.get(Note)
        self.assertIsInstance(note_admin, NoteAdmin)

        form_class = note_admin.get_form(request)

        self.assertIn("lead", form_class.base_fields)
        self.assertIn("candidate", form_class.base_fields)
        self.assertIn("job_description", form_class.base_fields)
        self.assertNotIn("client", form_class.base_fields)
