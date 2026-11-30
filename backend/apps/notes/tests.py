from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.choices import CandidateJobStage
from apps.candidates.models import Candidate, CandidateJobCorelation
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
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
        note.refresh_from_db()
        self.assertEqual(note.note, "Updated job note")
        payload = self._unwrap(response)
        self.assertEqual(payload["id"], note.id)
        self.assertEqual(payload["note"], "Updated job note")
        self.assertIn("created_at", payload)
        self.assertIn("updated_at", payload)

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

    def test_candidate_note_with_pipeline_job_id_bumps_last_activity_at(self):
        stale = timezone.now() - timezone.timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(last_activity_at=stale)
        self.job.refresh_from_db()
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
        )
        other_job = JobDescription.objects.create(
            lead=self.lead,
            owner=self.user,
            industry_designation="Other Role",
        )
        JobDescription.objects.filter(pk=other_job.pk).update(last_activity_at=stale)
        other_job.refresh_from_db()

        response = self.client.post(
            self.list_url,
            {
                "candidate": self.candidate.id,
                "note": "Shortlist follow-up",
                "pipeline_job_id": self.job.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.job.refresh_from_db()
        other_job.refresh_from_db()
        self.assertGreater(self.job.last_activity_at, stale)
        self.assertEqual(other_job.last_activity_at, stale)

    def test_candidate_note_without_pipeline_job_id_does_not_bump_job(self):
        stale = timezone.now() - timezone.timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(last_activity_at=stale)
        self.job.refresh_from_db()
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
        )
        response = self.client.post(
            self.list_url,
            {"candidate": self.candidate.id, "note": "Generic note"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.job.refresh_from_db()
        self.assertEqual(self.job.last_activity_at, stale)

    def test_candidate_note_update_noop_does_not_bump_job(self):
        stale = timezone.now() - timezone.timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(last_activity_at=stale)
        self.job.refresh_from_db()
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
        )
        note = Note.objects.create(
            user=self.user,
            candidate=self.candidate,
            note="Same text",
        )
        response = self.client.patch(
            f"{self.list_url}{note.id}/",
            {"note": "Same text", "pipeline_job_id": self.job.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job.refresh_from_db()
        self.assertEqual(self.job.last_activity_at, stale)

    def test_candidate_note_rejects_pipeline_without_shortlist_link(self):
        response = self.client.post(
            self.list_url,
            {
                "candidate": self.candidate.id,
                "note": "No link",
                "pipeline_job_id": self.job.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Note.objects.filter(candidate=self.candidate, note="No link").exists())

    def test_candidate_note_patch_text_change_bumps_only_target_job_last_activity(self):
        stale = timezone.now() - timezone.timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(last_activity_at=stale)
        self.job.refresh_from_db()
        other_job = JobDescription.objects.create(
            lead=self.lead,
            owner=self.user,
            industry_designation="Parallel Opening",
        )
        JobDescription.objects.filter(pk=other_job.pk).update(last_activity_at=stale)
        other_job.refresh_from_db()
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=other_job,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
        )
        note = Note.objects.create(
            user=self.user,
            candidate=self.candidate,
            note="Initial shortlist note",
        )

        response = self.client.patch(
            f"{self.list_url}{note.id}/",
            {
                "note": "Updated shortlist note",
                "pipeline_job_id": self.job.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        note.refresh_from_db()
        self.assertEqual(note.note, "Updated shortlist note")
        self.job.refresh_from_db()
        other_job.refresh_from_db()
        self.assertGreater(self.job.last_activity_at, stale)
        self.assertEqual(other_job.last_activity_at, stale)

    def test_candidate_note_rejects_withdrawn_link_on_create(self):
        stale = timezone.now() - timezone.timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(last_activity_at=stale)
        self.job.refresh_from_db()
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.WITHDRAWN,
        )
        response = self.client.post(
            self.list_url,
            {
                "candidate": self.candidate.id,
                "note": "Should not persist",
                "pipeline_job_id": self.job.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(
            Note.objects.filter(candidate=self.candidate, note="Should not persist").exists()
        )
        self.job.refresh_from_db()
        self.assertEqual(self.job.last_activity_at, stale)

    def test_candidate_note_rejects_withdrawn_link_on_patch(self):
        stale = timezone.now() - timezone.timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(last_activity_at=stale)
        self.job.refresh_from_db()
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.WITHDRAWN,
        )
        note = Note.objects.create(
            user=self.user,
            candidate=self.candidate,
            note="Before edit",
        )
        response = self.client.patch(
            f"{self.list_url}{note.id}/",
            {
                "note": "After edit",
                "pipeline_job_id": self.job.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        note.refresh_from_db()
        self.assertEqual(note.note, "Before edit")
        self.job.refresh_from_db()
        self.assertEqual(self.job.last_activity_at, stale)

    def test_candidate_note_foreign_pipeline_job_id_rejected_without_activity_bump(self):
        stale = timezone.now() - timezone.timedelta(days=30)
        JobDescription.objects.filter(pk=self.job.pk).update(last_activity_at=stale)
        self.job.refresh_from_db()
        other_lead = Lead.objects.create(
            owner=self.other_user,
            first_name="Foreign",
            last_name="Co",
            email="foreign.co@example.com",
            company_name="Foreign Co",
        )
        foreign_job = JobDescription.objects.create(
            lead=other_lead,
            owner=self.other_user,
            industry_designation="Hidden Role",
        )
        foreign_stale = timezone.now() - timezone.timedelta(days=60)
        JobDescription.objects.filter(pk=foreign_job.pk).update(last_activity_at=foreign_stale)
        foreign_job.refresh_from_db()
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
        )

        response = self.client.post(
            self.list_url,
            {
                "candidate": self.candidate.id,
                "note": "Cross-company attempt",
                "pipeline_job_id": foreign_job.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(
            Note.objects.filter(candidate=self.candidate, note="Cross-company attempt").exists()
        )
        self.job.refresh_from_db()
        foreign_job.refresh_from_db()
        self.assertEqual(self.job.last_activity_at, stale)
        self.assertEqual(foreign_job.last_activity_at, foreign_stale)
